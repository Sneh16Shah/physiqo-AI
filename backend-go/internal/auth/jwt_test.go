package auth

import (
	"testing"

	"github.com/google/uuid"
)

func TestTokenSignVerifyAndRejectTamper(t *testing.T) {
	tm := NewTokenManager("super-secret-signing-key-at-least-32-bytes!!")
	uid := uuid.New()

	tok, err := tm.Generate(uid, "user@example.com", "USER")
	if err != nil {
		t.Fatalf("generate failed: %v", err)
	}

	gotID, gotEmail, gotRole, err := tm.Verify(tok)
	if err != nil {
		t.Fatalf("verify failed: %v", err)
	}
	if gotID != uid || gotEmail != "user@example.com" || gotRole != "USER" {
		t.Fatalf("unexpected claims: id=%v email=%q role=%q", gotID, gotEmail, gotRole)
	}

	if _, _, _, err := tm.Verify(tok + "tampered"); err == nil {
		t.Fatal("expected error for tampered token")
	}

	other := NewTokenManager("different-secret-signing-key-at-least-32-bytes!")
	if _, _, _, err := other.Verify(tok); err == nil {
		t.Fatal("expected error for token signed with wrong secret")
	}
}
