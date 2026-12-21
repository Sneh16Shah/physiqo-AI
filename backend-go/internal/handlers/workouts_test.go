package handlers

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestOptionalFieldRatingSemantics(t *testing.T) {
	type payload struct {
		Rating OptionalField[int] `json:"rating"`
	}

	// 1. Omitted field -> leave DB value unchanged
	var omitted payload
	if err := json.Unmarshal([]byte(`{}`), &omitted); err != nil {
		t.Fatalf("unexpected unmarshal error for omitted: %v", err)
	}
	update, val, ok := resolveSessionRating(omitted.Rating)
	if !ok || update || val != nil {
		t.Fatalf("omitted: got update=%v val=%v ok=%v, want update=false val=nil ok=true", update, val, ok)
	}

	// 2. Explicit null -> clear DB value to NULL
	var cleared payload
	if err := json.Unmarshal([]byte(`{"rating": null}`), &cleared); err != nil {
		t.Fatalf("unexpected unmarshal error for null: %v", err)
	}
	update, val, ok = resolveSessionRating(cleared.Rating)
	if !ok || !update || val != nil {
		t.Fatalf("null: got update=%v val=%v ok=%v, want update=true val=nil ok=true", update, val, ok)
	}

	// 3. Explicit 0 -> clear DB value to NULL (legacy sentinel compatibility)
	var zero payload
	if err := json.Unmarshal([]byte(`{"rating": 0}`), &zero); err != nil {
		t.Fatalf("unexpected unmarshal error for zero: %v", err)
	}
	update, val, ok = resolveSessionRating(zero.Rating)
	if !ok || !update || val != nil {
		t.Fatalf("zero: got update=%v val=%v ok=%v, want update=true val=nil ok=true", update, val, ok)
	}

	// 4. Valid numeric rating (1..5) -> update DB value
	for _, r := range []int{1, 3, 5} {
		raw, _ := json.Marshal(map[string]int{"rating": r})
		var numeric payload
		if err := json.Unmarshal(raw, &numeric); err != nil {
			t.Fatalf("unexpected unmarshal error for %d: %v", r, err)
		}
		update, val, ok = resolveSessionRating(numeric.Rating)
		if !ok || !update || val == nil || *val != r {
			t.Fatalf("rating %d: got update=%v val=%v ok=%v, want update=true val=%d ok=true", r, update, val, ok, r)
		}
	}

	// 5. Out-of-range rating -> validation error
	for _, invalid := range []int{-1, 6} {
		raw, _ := json.Marshal(map[string]int{"rating": invalid})
		var bad payload
		if err := json.Unmarshal(raw, &bad); err != nil {
			t.Fatalf("unexpected unmarshal error for %d: %v", invalid, err)
		}
		_, _, ok = resolveSessionRating(bad.Rating)
		if ok {
			t.Fatalf("rating %d: expected ok=false", invalid)
		}
	}
}

func TestOptionalFieldVolumeSemantics(t *testing.T) {
	type payload struct {
		TotalVolumeKg OptionalField[float64] `json:"totalVolumeKg"`
	}

	var omitted payload
	_ = json.Unmarshal([]byte(`{}`), &omitted)
	if update, val := resolveSessionVolume(omitted.TotalVolumeKg); update || val != nil {
		t.Fatalf("omitted volume: got update=%v val=%v, want false/nil", update, val)
	}

	var cleared payload
	_ = json.Unmarshal([]byte(`{"totalVolumeKg": null}`), &cleared)
	if update, val := resolveSessionVolume(cleared.TotalVolumeKg); !update || val != nil {
		t.Fatalf("null volume: got update=%v val=%v, want true/nil", update, val)
	}

	var neg payload
	_ = json.Unmarshal([]byte(`{"totalVolumeKg": -1}`), &neg)
	if update, val := resolveSessionVolume(neg.TotalVolumeKg); !update || val != nil {
		t.Fatalf("negative volume: got update=%v val=%v, want true/nil", update, val)
	}

	var numeric payload
	_ = json.Unmarshal([]byte(`{"totalVolumeKg": 1250.5}`), &numeric)
	if update, val := resolveSessionVolume(numeric.TotalVolumeKg); !update || val == nil || *val != 1250.5 {
		t.Fatalf("numeric volume: got update=%v val=%v, want true/1250.5", update, val)
	}
}

func TestSessionCursorRoundTripAndValidation(t *testing.T) {
	ts := time.Date(2026, 12, 20, 10, 30, 45, 123456000, time.UTC)
	id := uuid.New()

	encoded := encodeSessionCursor(ts, id)
	decoded, err := decodeSessionCursor(encoded)
	if err != nil {
		t.Fatalf("decode valid cursor failed: %v", err)
	}
	if !decoded.StartedAt.Equal(ts) {
		t.Fatalf("cursor timestamp mismatch: got %v want %v", decoded.StartedAt, ts)
	}
	if decoded.ID != id {
		t.Fatalf("cursor ID mismatch: got %v want %v", decoded.ID, id)
	}

	for _, bad := range []string{"", "not-base64!!!", "e30", "eyJpZCI6IjAwMDAwMDAwLTAwMDAtMDAwMC0wMDAwLTAwMDAwMDAwMDAwMCJ9"} {
		if _, err := decodeSessionCursor(bad); err == nil {
			t.Fatalf("expected error decoding invalid cursor %q", bad)
		}
	}
}

func TestGroupSetsBySessionPreservesStructuredCardioFields(t *testing.T) {
	s1 := uuid.New()
	s2 := uuid.New()
	exRun := uuid.New()
	exCycle := uuid.New()
	dist := 5000.0
	speed := 10.0
	incline := 1.5
	dur1 := 1800
	dur2 := 1800
	userNote := "Felt great on the hills"

	grouped := groupSetsBySession([]setRow{
		{
			SessionID:       s1,
			ID:              uuid.New(),
			SetNumber:       1,
			SetType:         "WORKING",
			DurationSeconds: &dur1,
			DistanceMeters:  &dist,
			SpeedKph:        &speed,
			InclinePercent:  &incline,
			Notes:           &userNote,
			Completed:       true,
			ExerciseID:      exRun,
			ExerciseName:    "Running",
			ExerciseCat:     "CARDIO",
		},
		{
			SessionID:       s1,
			ID:              uuid.New(),
			SetNumber:       1,
			SetType:         "WORKING",
			DurationSeconds: &dur2,
			Completed:       true,
			ExerciseID:      exCycle,
			ExerciseName:    "Stationary Bike",
			ExerciseCat:     "CARDIO",
		},
		{
			SessionID:    s2,
			ID:           uuid.New(),
			SetNumber:    1,
			SetType:      "WORKING",
			Completed:    true,
			ExerciseID:   exRun,
			ExerciseName: "Running",
			ExerciseCat:  "CARDIO",
		},
	})

	if len(grouped[s1]) != 2 {
		t.Fatalf("session 1 sets: got %d want 2", len(grouped[s1]))
	}
	if len(grouped[s2]) != 1 {
		t.Fatalf("session 2 sets: got %d want 1", len(grouped[s2]))
	}
	first := grouped[s1][0]
	if first["distanceMeters"] == nil || *(first["distanceMeters"].(*float64)) != 5000.0 {
		t.Fatalf("expected distanceMeters=5000.0, got %v", first["distanceMeters"])
	}
	if first["speedKph"] == nil || *(first["speedKph"].(*float64)) != 10.0 {
		t.Fatalf("expected speedKph=10.0, got %v", first["speedKph"])
	}
	if first["inclinePercent"] == nil || *(first["inclinePercent"].(*float64)) != 1.5 {
		t.Fatalf("expected inclinePercent=1.5, got %v", first["inclinePercent"])
	}
	if first["notes"] == nil || *(first["notes"].(*string)) != userNote {
		t.Fatalf("expected user-written note to be preserved, got %v", first["notes"])
	}
}

func TestValidateSessionSetAndIdempotencyKey(t *testing.T) {
	dist := 4000.0
	dur := 1703
	speed := 8.5
	valid := sessionSetPayload{
		Exercise:        &exerciseRefPayload{Name: "Running"},
		SetNumber:       1,
		SetType:         "WORKING",
		DistanceMeters:  &dist,
		DurationSeconds: &dur,
		SpeedKph:        &speed,
	}
	if msg := validateSessionSet(valid); msg != "" {
		t.Fatalf("expected valid running set, got error: %s", msg)
	}

	negDist := -10.0
	badDist := valid
	badDist.DistanceMeters = &negDist
	if msg := validateSessionSet(badDist); msg == "" {
		t.Fatalf("expected validation error for negative distance")
	}

	noEx := sessionSetPayload{SetNumber: 1}
	if msg := validateSessionSet(noEx); msg == "" {
		t.Fatalf("expected validation error for missing exercise")
	}

	if normalizeIdempotencyKey("   ") != nil {
		t.Fatalf("expected nil for blank idempotency key")
	}
	if k := normalizeIdempotencyKey("  abc-123  "); k == nil || *k != "abc-123" {
		t.Fatalf("expected trimmed key abc-123, got %v", k)
	}
}
