package handlers

import "testing"

func TestComputeCorrectionStatus(t *testing.T) {
	orig := 74.2

	// OCR field left unchanged by human reviewer -> NOT corrected
	corrected, preserved := computeCorrectionStatus("OCR", 74.2, &orig)
	if corrected || preserved == nil || *preserved != 74.2 {
		t.Fatalf("unchanged OCR: got corrected=%v preserved=%v, want false/74.2", corrected, preserved)
	}

	// OCR field edited by human reviewer -> corrected=true, original preserved
	corrected, preserved = computeCorrectionStatus("OCR", 74.8, &orig)
	if !corrected || preserved == nil || *preserved != 74.2 {
		t.Fatalf("edited OCR: got corrected=%v preserved=%v, want true/74.2", corrected, preserved)
	}

	// OCR field added by human reviewer (AI missed it) -> corrected=true, original=nil
	corrected, preserved = computeCorrectionStatus("OCR", 34.1, nil)
	if !corrected || preserved != nil {
		t.Fatalf("added OCR: got corrected=%v preserved=%v, want true/nil", corrected, preserved)
	}

	// Manual report -> never flagged as AI correction
	corrected, preserved = computeCorrectionStatus("MANUAL", 74.2, nil)
	if corrected || preserved != nil {
		t.Fatalf("manual: got corrected=%v preserved=%v, want false/nil", corrected, preserved)
	}
}
