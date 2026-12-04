package com.physiqo.workout.service;

import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.workout.entity.Exercise;
import com.physiqo.workout.entity.ExerciseSet;
import com.physiqo.workout.entity.WorkoutSession;
import com.physiqo.workout.repository.ExerciseRepository;
import com.physiqo.workout.repository.ExerciseSetRepository;
import com.physiqo.workout.repository.WorkoutSessionRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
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
        if (session.getSets() != null) {
            for (ExerciseSet set : session.getSets()) {
                set.setId(null);
                set.setSession(session);
                if (set.getExercise() != null) {
                    set.setExercise(resolveExercise(set.getExercise(), userId));
                }
            }
        }
        return sessionRepository.save(session);
    }

    @Transactional
    public WorkoutSession updateSession(UUID id, UUID userId, WorkoutSession updated) {
        WorkoutSession session = sessionRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_SESSION, "Workout session not found: " + id));

        if (updated.getSessionName() != null) {
            session.setSessionName(updated.getSessionName().isBlank() ? null : updated.getSessionName().trim());
        }
        if (updated.getStartedAt() != null) {
            session.setStartedAt(updated.getStartedAt());
        }
        if (updated.getCompletedAt() != null) {
            session.setCompletedAt(updated.getCompletedAt());
        }
        if (updated.getDurationMinutes() != null) {
            session.setDurationMinutes(Math.max(0, updated.getDurationMinutes()));
        } else if (updated.getCompletedAt() != null && session.getStartedAt() != null) {
            long minutes = Duration.between(session.getStartedAt(), updated.getCompletedAt()).toMinutes();
            session.setDurationMinutes((int) Math.max(1, minutes));
        }
        if (updated.getTotalVolumeKg() != null) {
            session.setTotalVolumeKg(updated.getTotalVolumeKg().compareTo(BigDecimal.ZERO) < 0 ? null : updated.getTotalVolumeKg());
        }
        if (updated.getNotes() != null) {
            session.setNotes(updated.getNotes().isBlank() ? null : updated.getNotes().trim());
        }
        if (updated.getRating() != null) {
            session.setRating(updated.getRating() <= 0 ? null : Math.min(5, updated.getRating()));
        }

        return sessionRepository.save(session);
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
