//! WASM evaluator host wired to wasmtime 23.
//!
//! Calling convention (per `sdks/core-go/wasm-host.md`):
//!   1. `alloc(len) -> ptr`
//!   2. write payload bytes at `ptr`
//!   3. `evaluate_call(ptr, len) -> i64` packed as `(out_ptr << 32) | out_len`
//!   4. read output, JSON-parse, return.
//!   5. `dealloc(ptr, len)` for both buffers.

use std::path::Path;

use serde_json::Value;
use thiserror::Error;
use wasmtime::{Engine, Instance, Linker, Memory, Module, Store, TypedFunc};

use crate::types::{EvalContext, EvalRequest, EvalResult, Ruleset};

#[derive(Debug, Error)]
pub enum EvalError {
    #[error("wasm not loaded")]
    NotLoaded,
    #[error("wasm error: {0}")]
    Wasm(String),
    #[error("missing export: {0}")]
    MissingExport(&'static str),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
}

pub struct WasmEvaluator {
    engine: Engine,
    store: Store<()>,
    instance: Instance,
    memory: Memory,
    alloc: TypedFunc<i32, i32>,
    dealloc: Option<TypedFunc<(i32, i32), ()>>,
    eval: TypedFunc<(i32, i32), i64>,
}

impl WasmEvaluator {
    pub fn from_path<P: AsRef<Path>>(path: P) -> Result<Self, EvalError> {
        let bytes = std::fs::read(path)?;
        Self::from_bytes(&bytes)
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, EvalError> {
        let engine = Engine::default();
        let module = Module::new(&engine, bytes).map_err(|e| EvalError::Wasm(e.to_string()))?;
        let linker: Linker<()> = Linker::new(&engine);
        let mut store = Store::new(&engine, ());
        let instance = linker
            .instantiate(&mut store, &module)
            .map_err(|e| EvalError::Wasm(e.to_string()))?;

        // Reactor _start (no-op on command modules).
        if let Ok(start) = instance.get_typed_func::<(), ()>(&mut store, "_start") {
            let _ = start.call(&mut store, ());
        }

        let memory = instance
            .get_memory(&mut store, "memory")
            .ok_or(EvalError::MissingExport("memory"))?;
        let alloc = instance
            .get_typed_func::<i32, i32>(&mut store, "alloc")
            .map_err(|_| EvalError::MissingExport("alloc"))?;
        let eval = instance
            .get_typed_func::<(i32, i32), i64>(&mut store, "evaluate_call")
            .map_err(|_| EvalError::MissingExport("evaluate_call"))?;
        let dealloc = instance
            .get_typed_func::<(i32, i32), ()>(&mut store, "dealloc")
            .ok();

        Ok(Self {
            engine,
            store,
            instance,
            memory,
            alloc,
            dealloc,
            eval,
        })
    }

    pub fn evaluate(
        &mut self,
        ruleset: &Ruleset,
        flag_key: &str,
        context: &EvalContext,
    ) -> Result<EvalResult, EvalError> {
        let req = EvalRequest {
            ruleset,
            flag_key,
            context,
        };
        let payload = serde_json::to_vec(&req)?;
        let len = payload.len() as i32;
        let ptr = self
            .alloc
            .call(&mut self.store, len)
            .map_err(|e| EvalError::Wasm(e.to_string()))?;

        // Write payload.
        self.memory
            .write(&mut self.store, ptr as usize, &payload)
            .map_err(|e| EvalError::Wasm(e.to_string()))?;

        let packed = self
            .eval
            .call(&mut self.store, (ptr, len))
            .map_err(|e| EvalError::Wasm(e.to_string()))?;
        let out_ptr = ((packed as u64) >> 32) as i32;
        let out_len = ((packed as u64) & 0xFFFF_FFFF) as i32;

        let mut buf = vec![0u8; out_len as usize];
        self.memory
            .read(&self.store, out_ptr as usize, &mut buf)
            .map_err(|e| EvalError::Wasm(e.to_string()))?;
        let parsed: EvalResult = serde_json::from_slice(&buf)?;

        if let Some(dealloc) = &self.dealloc {
            let _ = dealloc.call(&mut self.store, (ptr, len));
            let _ = dealloc.call(&mut self.store, (out_ptr, out_len));
        }
        Ok(parsed)
    }
}

#[allow(dead_code)]
fn _coerce_value(v: &Value) -> Option<&Value> {
    Some(v)
}
