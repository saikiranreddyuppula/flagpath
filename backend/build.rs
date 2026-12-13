fn main() {
    // Re-expand the embed macros when files are added as well as changed.
    println!("cargo:rerun-if-changed=migrations");
    if std::env::var("PROFILE").as_deref() == Ok("release") {
        println!("cargo:rerun-if-changed=../frontend/dist");
    }
}
