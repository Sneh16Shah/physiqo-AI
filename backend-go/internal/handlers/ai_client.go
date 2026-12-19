package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/physiqo/backend-go/internal/config"
)

const maxImageUploadBytes = 15 << 20 // 15 MiB

var allowedImageMimeTypes = map[string]bool{
	"image/jpeg": true,
	"image/png":  true,
	"image/webp": true,
}

type uploadValidationError struct {
	status  int
	code    string
	message string
}

func readValidatedImageUpload(w http.ResponseWriter, r *http.Request) ([]byte, string, string, *uploadValidationError) {
	// Wrap the entire request body so oversized uploads return 413 instead of truncating.
	r.Body = http.MaxBytesReader(w, r.Body, maxImageUploadBytes+(1<<20))
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			return nil, "", "", &uploadValidationError{http.StatusRequestEntityTooLarge, "STORAGE_FILE_TOO_LARGE", "Uploaded image exceeds 15 MB limit"}
		}
		return nil, "", "", &uploadValidationError{http.StatusBadRequest, "VALIDATION_ERROR", "Invalid multipart upload"}
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		return nil, "", "", &uploadValidationError{http.StatusBadRequest, "VALIDATION_ERROR", "Please upload a non-empty image file"}
	}
	defer file.Close()

	// Read up to maxImageUploadBytes + 1 so we detect exact overflow reliably.
	fileBytes, err := io.ReadAll(io.LimitReader(file, maxImageUploadBytes+1))
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			return nil, "", "", &uploadValidationError{http.StatusRequestEntityTooLarge, "STORAGE_FILE_TOO_LARGE", "Uploaded image exceeds 15 MB limit"}
		}
		return nil, "", "", &uploadValidationError{http.StatusBadRequest, "VALIDATION_ERROR", "Failed to read uploaded image"}
	}
	if len(fileBytes) == 0 {
		return nil, "", "", &uploadValidationError{http.StatusBadRequest, "VALIDATION_ERROR", "Uploaded image has no content"}
	}
	if len(fileBytes) > maxImageUploadBytes {
		return nil, "", "", &uploadValidationError{http.StatusRequestEntityTooLarge, "STORAGE_FILE_TOO_LARGE", "Uploaded image exceeds 15 MB limit"}
	}

	// Sniff actual file bytes rather than trusting client-supplied Content-Type.
	detected := strings.ToLower(strings.TrimSpace(strings.Split(http.DetectContentType(fileBytes), ";")[0]))
	if !allowedImageMimeTypes[detected] {
		return nil, "", "", &uploadValidationError{http.StatusBadRequest, "VALIDATION_ERROR", "Only JPEG, PNG, and WEBP image files are supported"}
	}

	safeFilename := filepath.Base(strings.ReplaceAll(header.Filename, "\\", "/"))
	if safeFilename == "." || safeFilename == "/" || safeFilename == "" {
		safeFilename = "upload"
	}
	return fileBytes, detected, safeFilename, nil
}

type AIClient struct {
	Cfg        *config.Config
	HTTPClient *http.Client
}

func NewAIClient(cfg *config.Config) *AIClient {
	return &AIClient{
		Cfg: cfg,
		HTTPClient: &http.Client{
			Timeout: 180 * time.Second,
		},
	}
}

func (c *AIClient) PostJSON(ctx context.Context, path string, requestID uuid.UUID, payload any) (map[string]any, int, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Cfg.AIServiceURL+path, bytes.NewReader(raw))
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Service-Key", c.Cfg.AIServiceKey)
	req.Header.Set("X-Request-Id", requestID.String())

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, resp.StatusCode, err
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, resp.StatusCode, fmt.Errorf("%d %s: %s", resp.StatusCode, http.StatusText(resp.StatusCode), string(bodyBytes))
	}

	var parsed map[string]any
	if err := json.Unmarshal(bodyBytes, &parsed); err != nil {
		return nil, resp.StatusCode, err
	}
	return parsed, resp.StatusCode, nil
}

func (c *AIClient) PostMultipartFile(ctx context.Context, path string, requestID uuid.UUID, filename, contentType string, fileBytes []byte) (map[string]any, int, error) {
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)

	if filename == "" {
		filename = "upload.jpg"
	}
	if contentType == "" {
		contentType = "image/jpeg"
	}

	h := make(textproto.MIMEHeader)
	h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename="%s"`, filename))
	h.Set("Content-Type", contentType)

	part, err := writer.CreatePart(h)
	if err != nil {
		return nil, 0, err
	}
	if _, err := part.Write(fileBytes); err != nil {
		return nil, 0, err
	}
	if err := writer.Close(); err != nil {
		return nil, 0, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.Cfg.AIServiceURL+path, &buf)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("Content-Type", writer.FormDataContentType())
	req.Header.Set("X-Service-Key", c.Cfg.AIServiceKey)
	req.Header.Set("X-Request-Id", requestID.String())

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, resp.StatusCode, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, resp.StatusCode, fmt.Errorf("%d %s: %s", resp.StatusCode, http.StatusText(resp.StatusCode), string(bodyBytes))
	}

	var parsed map[string]any
	if err := json.Unmarshal(bodyBytes, &parsed); err != nil {
		return nil, resp.StatusCode, err
	}
	return parsed, resp.StatusCode, nil
}
