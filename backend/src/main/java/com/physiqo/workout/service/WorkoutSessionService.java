package com.physiqo.workout.service;

import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.workout.dto.ExerciseRefDto;
import com.physiqo.workout.dto.ExerciseSetRequest;
import com.physiqo.workout.dto.WorkoutSessionRequest;
import com.physiqo.workout.entity.Exercise;
import com.physiqo.workout.entity.ExerciseSet;
import com.physiqo.workout.entity.WorkoutSession;
import com.physiqo.workout.repository.ExerciseRepository;
import com.physiqo.workout.repository.ExerciseSetRepository;
import com.physiqo.workout.repository.WorkoutSessionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class WorkoutSessionService {

    private final WorkoutSessionRepository sessionRepository;
    private final ExerciseSetRepository setRepository;
    private final ExerciseRepository exerciseRepository;

    @Transactional
    public WorkoutSession startSession(UUID userId, WorkoutSession session) {
        session.setId(null);
        session.setUserId(userId);
        if (session.getStartedAt() == null) {
            session.setStartedAt(Instant.now());
        }
        String normalizedKey = normalizeIdempotencyKey(session.getIdempotencyKey());
        session.setIdempotencyKey(normalizedKey);
        if (normalizedKey != null) {
            Optional<WorkoutSession> existing = sessionRepository.findByUserIdAndIdempotencyKey(userId, normalizedKey);
            if (existing.isPresent()) {
                return existing.get();
            }
        }
        if (session.getSets() != null) {
            for (ExerciseSet set : session.getSets()) {
                set.setId(null);
                set.setSession(session);
                if (set.getSetType() == null || set.getSetType().isBlank()) {
                    set.setSetType("WORKING");
                }
                if (set.getCompleted() == null) {
                    set.setCompleted(true);
                }
                if (set.getExercise() != null) {
                    set.setExercise(resolveExercise(set.getExercise(), userId));
                }
            }
        }
        return saveWithIdempotencyFallback(userId, normalizedKey, session);
    }

    @Transactional
    public WorkoutSession createSessionAtomic(UUID userId, WorkoutSessionRequest request, String headerIdempotencyKey) {
        String key = normalizeIdempotencyKey(
                headerIdempotencyKey != null && !headerIdempotencyKey.isBlank()
                        ? headerIdempotencyKey
                        : request.getIdempotencyKey()
        );
        if (key != null) {
            Optional<WorkoutSession> existing = sessionRepository.findByUserIdAndIdempotencyKey(userId, key);
            if (existing.isPresent()) {
                return existing.get();
            }
        }

        Instant startedAt = request.getStartedAt() != null ? request.getStartedAt() : Instant.now();
        Integer durationMinutes = request.getDurationMinutes();
        if (durationMinutes != null) {
            durationMinutes = Math.max(0, durationMinutes);
        } else if (request.getCompletedAt() != null) {
            long minutes = Duration.between(startedAt, request.getCompletedAt()).toMinutes();
            durationMinutes = (int) Math.max(1, minutes);
        }

        BigDecimal totalVolumeKg = request.getTotalVolumeKg();
        if (totalVolumeKg != null && totalVolumeKg.compareTo(BigDecimal.ZERO) < 0) {
            totalVolumeKg = null;
        }

        Integer rating = request.getRating();
        if (rating != null) {
            rating = rating <= 0 ? null : Math.min(5, rating);
        }

        WorkoutSession session = WorkoutSession.builder()
                .userId(userId)
                .planId(request.getPlanId())
                .dayId(request.getDayId())
                .sessionName(request.getSessionName() == null || request.getSessionName().isBlank() ? null : request.getSessionName().trim())
                .startedAt(startedAt)
                .completedAt(request.getCompletedAt())
                .durationMinutes(durationMinutes)
                .totalVolumeKg(totalVolumeKg)
                .notes(request.getNotes() == null || request.getNotes().isBlank() ? null : request.getNotes().trim())
                .rating(rating)
                .idempotencyKey(key)
                .build();

        if (request.getSets() != null) {
            for (ExerciseSetRequest setReq : request.getSets()) {
                Exercise resolvedExercise = resolveExercise(toExerciseEntity(setReq.getExercise()), userId);
                ExerciseSet set = ExerciseSet.builder()
                        .session(session)
                        .exercise(resolvedExercise)
                        .setNumber(setReq.getSetNumber())
                        .setType(setReq.getSetType() == null || setReq.getSetType().isBlank() ? "WORKING" : setReq.getSetType().trim())
                        .weightKg(setReq.getWeightKg())
                        .reps(setReq.getReps())
                        .durationSeconds(setReq.getDurationSeconds())
                        .distanceMeters(setReq.getDistanceMeters())
                        .speedKph(setReq.getSpeedKph())
                        .inclinePercent(setReq.getInclinePercent())
                        .rpe(setReq.getRpe())
                        .completed(setReq.getCompleted() != null ? setReq.getCompleted() : true)
                        .notes(setReq.getNotes())
                        .build();
                session.getSets().add(set);
            }
        }

        return saveWithIdempotencyFallback(userId, key, session);
    }

    private WorkoutSession saveWithIdempotencyFallback(UUID userId, String normalizedKey, WorkoutSession session) {
        try {
            return sessionRepository.saveAndFlush(session);
        } catch (DataIntegrityViolationException ex) {
            if (normalizedKey != null) {
                Optional<WorkoutSession> existing = sessionRepository.findByUserIdAndIdempotencyKey(userId, normalizedKey);
                if (existing.isPresent()) {
                    return existing.get();
                }
            }
            throw ex;
        }
    }

    private String normalizeIdempotencyKey(String rawKey) {
        if (rawKey == null || rawKey.isBlank()) {
            return null;
        }
        String trimmed = rawKey.trim();
        return trimmed.length() > 128 ? trimmed.substring(0, 128) : trimmed;
    }

    private Exercise toExerciseEntity(ExerciseRefDto ref) {
        if (ref == null) {
            return null;
        }
        return Exercise.builder()
                .id(ref.getId())
                .name(ref.getName())
                .build();
    }

    @Transactional
    public WorkoutSession updateSession(UUID id, UUID userId, WorkoutSession updated) {
        WorkoutSession session = sessionRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Workout session not found: " + id));

        applySummaryFields(
                session,
                updated.getSessionName(),
                updated.getStartedAt(),
                updated.getCompletedAt(),
                updated.getDurationMinutes(),
                updated.getTotalVolumeKg(),
                updated.getNotes(),
                updated.getRating(),
                updated.getRating() != null
        );

        return sessionRepository.save(session);
    }

    @Transactional
    public WorkoutSession updateSessionAtomic(UUID id, UUID userId, WorkoutSessionRequest request) {
        WorkoutSession session = sessionRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Workout session not found: " + id));

        applySummaryFields(
                session,
                request.getSessionName(),
                request.getStartedAt(),
                request.getCompletedAt(),
                request.getDurationMinutes(),
                request.getTotalVolumeKg(),
                request.getNotes(),
                request.getRating(),
                request.isRatingPresent() || request.getRating() != null
        );

        if (request.getSets() != null) {
            reconcileSets(session, userId, request.getSets());
        }

        return sessionRepository.saveAndFlush(session);
    }

    private void applySummaryFields(
            WorkoutSession session,
            String sessionName,
            Instant startedAt,
            Instant completedAt,
            Integer durationMinutes,
            BigDecimal totalVolumeKg,
            String notes,
            Integer rating,
            boolean ratingPresent) {
        if (sessionName != null) {
            session.setSessionName(sessionName.isBlank() ? null : sessionName.trim());
        }
        if (startedAt != null) {
            session.setStartedAt(startedAt);
        }
        if (completedAt != null) {
            session.setCompletedAt(completedAt);
        }
        if (durationMinutes != null) {
            session.setDurationMinutes(Math.max(0, durationMinutes));
        } else if (completedAt != null && session.getStartedAt() != null) {
            long minutes = Duration.between(session.getStartedAt(), completedAt).toMinutes();
            session.setDurationMinutes((int) Math.max(1, minutes));
        }
        if (totalVolumeKg != null) {
            session.setTotalVolumeKg(totalVolumeKg.compareTo(BigDecimal.ZERO) < 0 ? null : totalVolumeKg);
        }
        if (notes != null) {
            session.setNotes(notes.isBlank() ? null : notes.trim());
        }
        if (ratingPresent) {
            session.setRating(rating == null || rating <= 0 ? null : Math.min(5, rating));
        }
    }

    private void reconcileSets(WorkoutSession session, UUID userId, List<ExerciseSetRequest> incomingSets) {
        Map<UUID, ExerciseSet> existingById = new HashMap<>();
        for (ExerciseSet existing : session.getSets()) {
            if (existing.getId() != null) {
                existingById.put(existing.getId(), existing);
            }
        }

        Set<UUID> retainedIds = new HashSet<>();
        for (ExerciseSetRequest setReq : incomingSets) {
            if (setReq.getId() != null) {
                ExerciseSet target = existingById.get(setReq.getId());
                if (target == null) {
                    throw new ResourceNotFoundException(
                            ErrorCode.NOT_FOUND_WORKOUT_SESSION,
                            "Set not found in session: " + setReq.getId()
                    );
                }
                if (setReq.getExercise() != null &&
                        (setReq.getExercise().getId() != null ||
                                (setReq.getExercise().getName() != null && !setReq.getExercise().getName().isBlank()))) {
                    target.setExercise(resolveExercise(toExerciseEntity(setReq.getExercise()), userId));
                }
                if (setReq.getSetNumber() != null) {
                    target.setSetNumber(setReq.getSetNumber());
                }
                if (setReq.getSetType() != null && !setReq.getSetType().isBlank()) {
                    target.setSetType(setReq.getSetType().trim());
                }
                if (setReq.getWeightKg() != null) {
                    target.setWeightKg(setReq.getWeightKg());
                }
                if (setReq.getReps() != null) {
                    target.setReps(setReq.getReps());
                }
                if (setReq.getDurationSeconds() != null) {
                    target.setDurationSeconds(setReq.getDurationSeconds());
                }
                if (setReq.getDistanceMeters() != null) {
                    target.setDistanceMeters(setReq.getDistanceMeters());
                }
                if (setReq.getSpeedKph() != null) {
                    target.setSpeedKph(setReq.getSpeedKph());
                }
                if (setReq.getInclinePercent() != null) {
                    target.setInclinePercent(setReq.getInclinePercent());
                }
                if (setReq.getRpe() != null) {
                    target.setRpe(setReq.getRpe());
                }
                if (setReq.getCompleted() != null) {
                    target.setCompleted(setReq.getCompleted());
                }
                target.setNotes(setReq.getNotes());
                retainedIds.add(target.getId());
            } else {
                Exercise resolvedExercise = resolveExercise(toExerciseEntity(setReq.getExercise()), userId);
                ExerciseSet created = ExerciseSet.builder()
                        .session(session)
                        .exercise(resolvedExercise)
                        .setNumber(setReq.getSetNumber())
                        .setType(setReq.getSetType() == null || setReq.getSetType().isBlank() ? "WORKING" : setReq.getSetType().trim())
                        .weightKg(setReq.getWeightKg())
                        .reps(setReq.getReps())
                        .durationSeconds(setReq.getDurationSeconds())
                        .distanceMeters(setReq.getDistanceMeters())
                        .speedKph(setReq.getSpeedKph())
                        .inclinePercent(setReq.getInclinePercent())
                        .rpe(setReq.getRpe())
                        .completed(setReq.getCompleted() != null ? setReq.getCompleted() : true)
                        .notes(setReq.getNotes())
                        .build();
                session.getSets().add(created);
            }
        }

        // Remove any existing sets that were omitted from the incoming list (orphanRemoval deletes them).
        session.getSets().removeIf(existing -> existing.getId() != null && !retainedIds.contains(existing.getId()));
    }

    @Transactional
    public ExerciseSet logSet(UUID sessionId, UUID userId, ExerciseSet exerciseSet) {
        WorkoutSession session = sessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Workout session not found: " + sessionId));

        exerciseSet.setId(null);
        Exercise resolvedExercise = resolveExercise(exerciseSet.getExercise(), userId);
        exerciseSet.setExercise(resolvedExercise);
        exerciseSet.setSession(session);
        if (exerciseSet.getSetType() == null || exerciseSet.getSetType().isBlank()) {
            exerciseSet.setSetType("WORKING");
        }
        return setRepository.save(exerciseSet);
    }

    private Exercise resolveExercise(Exercise input, UUID userId) {
        if (input == null) {
            throw new ResourceNotFoundException(ErrorCode.NOT_FOUND_EXERCISE, "Exercise is required");
        }
        if (input.getId() != null) {
            return exerciseRepository.findById(input.getId())
                    .filter(ex -> !ex.isCustom() || userId.equals(ex.getCreatedBy()))
                    .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_EXERCISE, "Exercise not found: " + input.getId()));
        }
        if (input.getName() != null && !input.getName().isBlank()) {
            String trimmedName = input.getName().trim();
            List<Exercise> existing = exerciseRepository.findAccessibleByName(trimmedName, userId);
            if (!existing.isEmpty()) {
                return existing.get(0);
            }
            Exercise customExercise = Exercise.builder()
                    .name(trimmedName)
                    .category("COMPOUND")
                    .equipment("OTHER")
                    .custom(true)
                    .createdBy(userId)
                    .build();
            return exerciseRepository.save(customExercise);
        }
        throw new ResourceNotFoundException(ErrorCode.NOT_FOUND_EXERCISE, "Exercise id or name is required");
    }

    @Transactional
    public ExerciseSet updateSet(UUID sessionId, UUID setId, UUID userId, ExerciseSet updated) {
        WorkoutSession session = sessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Workout session not found: " + sessionId));

        ExerciseSet set = setRepository.findById(setId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Set not found: " + setId));

        if (!set.getSession().getId().equals(session.getId())) {
            throw new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Set not found in session: " + setId);
        }

        if (updated.getExercise() != null &&
                (updated.getExercise().getId() != null ||
                 (updated.getExercise().getName() != null && !updated.getExercise().getName().isBlank()))) {
            set.setExercise(resolveExercise(updated.getExercise(), userId));
        }
        if (updated.getSetNumber() != null) set.setSetNumber(updated.getSetNumber());
        if (updated.getWeightKg() != null) set.setWeightKg(updated.getWeightKg());
        if (updated.getReps() != null) set.setReps(updated.getReps());
        if (updated.getDurationSeconds() != null) set.setDurationSeconds(updated.getDurationSeconds());
        if (updated.getDistanceMeters() != null) set.setDistanceMeters(updated.getDistanceMeters());
        if (updated.getSpeedKph() != null) set.setSpeedKph(updated.getSpeedKph());
        if (updated.getInclinePercent() != null) set.setInclinePercent(updated.getInclinePercent());
        if (updated.getRpe() != null) set.setRpe(updated.getRpe());
        if (updated.getSetType() != null) set.setSetType(updated.getSetType());
        if (updated.getCompleted() != null) set.setCompleted(updated.getCompleted());
        if (updated.getNotes() != null) set.setNotes(updated.getNotes());

        return setRepository.save(set);
    }

    @Transactional
    public void deleteSet(UUID sessionId, UUID setId, UUID userId) {
        WorkoutSession session = sessionRepository.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Workout session not found: " + sessionId));

        ExerciseSet set = setRepository.findById(setId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Set not found: " + setId));

        if (!set.getSession().getId().equals(session.getId())) {
            throw new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Set not found in session: " + setId);
        }

        session.getSets().removeIf(s -> s.getId().equals(setId));
        setRepository.delete(set);
    }

    @Transactional(readOnly = true)
    public Page<WorkoutSession> getSessions(UUID userId, Instant from, Instant to, Pageable pageable) {
        if (from != null || to != null) {
            Instant start = from != null ? from : Instant.EPOCH;
            Instant end = to != null ? to : Instant.parse("2100-01-01T00:00:00Z");
            return sessionRepository.findByUserIdAndStartedAtBetween(userId, start, end, pageable);
        }
        return sessionRepository.findByUserId(userId, pageable);
    }

    @Transactional(readOnly = true)
    public WorkoutSession getSessionById(UUID id, UUID userId) {
        return sessionRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Workout session not found: " + id));
    }

    @Transactional
    public void deleteSession(UUID id, UUID userId) {
        WorkoutSession session = sessionRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Workout session not found: " + id));
        sessionRepository.delete(session);
    }
}
