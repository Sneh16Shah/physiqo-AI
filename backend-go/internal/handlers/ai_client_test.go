package handlers

import (
	"bytes"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"testing"
)

func makeMultipartImageRequest(t *testing.T, filename, headerCT string, content []byte) *http.Request {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	h := make(textproto.MIMEHeader)
	h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename="%s"`, filename))
	h.Set("Content-Type", headerCT)
	part, err := w.CreatePart(h)
	if err != nil {
		t.Fatalf("create part: %v", err)
	}
	if _, err := part.Write(content); err != nil {
		t.Fatalf("write part: %v", err)
	}
	_ = w.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/body-composition/reports/upload", &buf)
	req.Header.Set("Content-Type", w.FormDataContentType())
	return req
}

func TestReadValidatedImageUploadRejectsSpoofedMime(t *testing.T) {
	req := makeMultipartImageRequest(t, "fake.jpg", "image/jpeg", []byte("<script>alert(1)</script>"))
	rec := httptest.NewRecorder()
	_, _, _, err := readValidatedImageUpload(rec, req)
	if err == nil || err.status != http.StatusBadRequest {
		t.Fatalf("expected 400 for spoofed image bytes, got %+v", err)
	}
}

func TestReadValidatedImageUploadAcceptsRealPNG(t *testing.T) {
	// Minimal valid PNG magic header
	pngBytes := []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D}
	req := makeMultipartImageRequest(t, "scan.png", "application/octet-stream", pngBytes)
	rec := httptest.NewRecorder()
	gotBytes, gotCT, _, err := readValidatedImageUpload(rec, req)
	if err != nil {
		t.Fatalf("unexpected error for real PNG: %+v", err)
	}
	if gotCT != "image/png" || len(gotBytes) != len(pngBytes) {
		t.Fatalf("got ct=%q len=%d, want image/png len=%d", gotCT, len(gotBytes), len(pngBytes))
	}
}

func TestReadValidatedImageUploadRejectsOversizedWith413(t *testing.T) {
	// Valid PNG header + >15 MiB padding
	big := make([]byte, maxImageUploadBytes+1024)
	copy(big, []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A})
	req := makeMultipartImageRequest(t, "huge.png", "image/png", big)
	rec := httptest.NewRecorder()
	_, _, _, err := readValidatedImageUpload(rec, req)
	if err == nil || err.status != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 for oversized file, got %+v", err)
	}
}
