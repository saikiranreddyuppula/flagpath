package core

import (
	"encoding/binary"
)

// MurmurHash3_32 implements the canonical x86_32 variant of MurmurHash3.
//
// Reference: Austin Appleby, https://github.com/aappleby/smhasher.
// This implementation is byte-for-byte compatible with the well-known
// reference output. The seed is provided by the caller (Flagstone uses 0).
func MurmurHash3_32(seed uint32, key string) uint32 {
	const (
		c1 uint32 = 0xcc9e2d51
		c2 uint32 = 0x1b873593
		r1 uint32 = 15
		r2 uint32 = 13
		m  uint32 = 5
		n  uint32 = 0xe6546b64
	)
	data := []byte(key)
	length := len(data)
	h1 := seed

	nblocks := length / 4
	for i := 0; i < nblocks; i++ {
		k1 := binary.LittleEndian.Uint32(data[i*4 : i*4+4])
		k1 *= c1
		k1 = (k1 << r1) | (k1 >> (32 - r1))
		k1 *= c2

		h1 ^= k1
		h1 = (h1 << r2) | (h1 >> (32 - r2))
		h1 = h1*m + n
	}

	tail := data[nblocks*4:]
	var k1 uint32
	switch length & 3 {
	case 3:
		k1 ^= uint32(tail[2]) << 16
		fallthrough
	case 2:
		k1 ^= uint32(tail[1]) << 8
		fallthrough
	case 1:
		k1 ^= uint32(tail[0])
		k1 *= c1
		k1 = (k1 << r1) | (k1 >> (32 - r1))
		k1 *= c2
		h1 ^= k1
	}

	h1 ^= uint32(length)
	h1 ^= h1 >> 16
	h1 *= 0x85ebca6b
	h1 ^= h1 >> 13
	h1 *= 0xc2b2ae35
	h1 ^= h1 >> 16
	return h1
}

// Bucket returns a deterministic integer in [0, 10000) for the given flag key
// and bucketing input. The bucket is computed as
//
//	MurmurHash3_32(0, flagKey + ":" + bucketKeyValue) % 10000
//
// and is used to compare against cumulative variant weights × 100.
func Bucket(flagKey, bucketKeyValue string) int {
	h := MurmurHash3_32(0, flagKey+":"+bucketKeyValue)
	return int(h % 10000)
}
