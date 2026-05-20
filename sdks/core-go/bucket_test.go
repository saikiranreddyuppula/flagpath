package core

import "testing"

// MurmurHash3_x86_32 reference test vectors. Verified independently against
// the Austin Appleby reference implementation. Any change to bucket.go that
// breaks these MUST be coordinated with the Rust backend evaluator and every
// other SDK; these vectors are part of the cross-language wire contract.
func TestMurmurHash3Vectors(t *testing.T) {
	cases := []struct {
		in   string
		want uint32
	}{
		{"hello", 0x248bfa47},
		{"", 0x00000000},
		{"a", 0x3c2569b2},
		{"ab", 0x9bbfd75f},
		{"abc", 0xb3dd93fa},
		{"abcd", 0x43ed676a},
		{"The quick brown fox jumps over the lazy dog", 0x2e4ff723},
		{"flagstone", 0x7780c550},
	}
	for _, c := range cases {
		got := MurmurHash3_32(0, c.in)
		if got != c.want {
			t.Errorf("MurmurHash3_32(0, %q) = 0x%08x, want 0x%08x", c.in, got, c.want)
		}
	}
}

func TestBucketRange(t *testing.T) {
	for i := 0; i < 1000; i++ {
		userID := "user_" + string(rune('a'+i%26)) + string(rune('a'+(i/26)%26))
		b := Bucket("flag-x", userID)
		if b < 0 || b >= 10000 {
			t.Fatalf("bucket out of range: %d", b)
		}
	}
}
