package com.physiqo.workout.service;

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
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class WorkoutSessionServiceTest {

    @Mock
    private WorkoutSessionRepository sessionRepository;

    @Mock
    private ExerciseSetRepository setRepository;

    @Mock
    private ExerciseRepository exerciseRepository;

    @InjectMocks
    private WorkoutSessionService service;

    @Test
    void updateSession_updatesAllEditableFields() {
        UUID userId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        Instant initialStart = Instant.parse("2026-12-04T08:00:00Z");
        Instant updatedStart = Instant.parse("2026-12-04T09:30:00Z");

        WorkoutSession existing = WorkoutSession.builder()
                .id(sessionId)
                .userId(userId)
                .startedAt(initialStart)
                .durationMinutes(1)
                .notes("Old notes")
                .build();

        when(sessionRepository.findByIdAndUserId(sessionId, userId)).thenReturn(Optional.of(existing));
        when(sessionRepository.save(any(WorkoutSession.class))).thenAnswer(inv -> inv.getArgument(0));

        WorkoutSession patch = WorkoutSession.builder()
                .sessionName("Push Day")
                .startedAt(updatedStart)
                .durationMinutes(45)
                .totalVolumeKg(new BigDecimal("3250"))
                .rating(5)
                .notes("Great session")
                .build();

        WorkoutSession result = service.updateSession(sessionId, userId, patch);

        assertThat(result.getSessionName()).isEqualTo("Push Day");
        assertThat(result.getStartedAt()).isEqualTo(updatedStart);
        assertThat(result.getDurationMinutes()).isEqualTo(45);
        assertThat(result.getTotalVolumeKg()).isEqualByComparingTo("3250");
        assertThat(result.getRating()).isEqualTo(5);
        assertThat(result.getNotes()).isEqualTo("Great session");
    }

    @Test
    void updateSession_clearsVolumeAndRatingWhenNegativeOrZeroSent() {
        UUID userId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();

        WorkoutSession existing = WorkoutSession.builder()
                .id(sessionId)
                .userId(userId)
                .startedAt(Instant.now())
                .totalVolumeKg(new BigDecimal("1000"))
                .rating(4)
                .build();

        when(sessionRepository.findByIdAndUserId(sessionId, userId)).thenReturn(Optional.of(existing));
        when(sessionRepository.save(any(WorkoutSession.class))).thenAnswer(inv -> inv.getArgument(0));

        WorkoutSession patch = WorkoutSession.builder()
                .totalVolumeKg(new BigDecimal("-1"))
                .rating(0)
                .build();

        WorkoutSession result = service.updateSession(sessionId, userId, patch);

        assertThat(result.getTotalVolumeKg()).isNull();
        assertThat(result.getRating()).isNull();
    }

    @Test
    void updateSet_rejectsSetFromDifferentSession() {
        UUID userId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        UUID otherSessionId = UUID.randomUUID();
        UUID setId = UUID.randomUUID();

        WorkoutSession targetSession = WorkoutSession.builder().id(sessionId).userId(userId).build();
        WorkoutSession otherSession = WorkoutSession.builder().id(otherSessionId).userId(userId).build();
        ExerciseSet foreignSet = ExerciseSet.builder()
                .id(setId)
                .session(otherSession)
                .exercise(Exercise.builder().id(UUID.randomUUID()).name("Squat").build())
                .setNumber(1)
                .build();

        when(sessionRepository.findByIdAndUserId(sessionId, userId)).thenReturn(Optional.of(targetSession));
        when(setRepository.findById(setId)).thenReturn(Optional.of(foreignSet));

        assertThatThrownBy(() -> service.updateSet(sessionId, setId, userId, new ExerciseSet()))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void logSet_resolvesExerciseByNameWhenIdIsNull() {
        UUID userId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        WorkoutSession session = WorkoutSession.builder().id(sessionId).userId(userId).build();
        Exercise matched = Exercise.builder().id(UUID.randomUUID()).name("Bench Press").build();

        when(sessionRepository.findByIdAndUserId(sessionId, userId)).thenReturn(Optional.of(session));
        when(exerciseRepository.findAccessibleByName("Bench Press", userId)).thenReturn(List.of(matched));
        when(setRepository.save(any(ExerciseSet.class))).thenAnswer(inv -> inv.getArgument(0));

        ExerciseSet input = ExerciseSet.builder()
                .exercise(Exercise.builder().name("Bench Press").build())
                .setNumber(1)
                .weightKg(new BigDecimal("80"))
                .reps(8)
                .completed(true)
                .build();

        ExerciseSet saved = service.logSet(sessionId, userId, input);

        assertThat(saved.getExercise()).isSameAs(matched);
        assertThat(saved.getSetType()).isEqualTo("WORKING");
        verify(setRepository).save(input);
    }

    @Test
    void createSessionAtomic_savesSessionAndSetsTogether() {
        UUID userId = UUID.randomUUID();
        UUID exId = UUID.randomUUID();
        Exercise bench = Exercise.builder().id(exId).name("Bench Press").custom(false).build();

        when(sessionRepository.findByUserIdAndIdempotencyKey(userId, "idem-123")).thenReturn(Optional.empty());
        when(exerciseRepository.findById(exId)).thenReturn(Optional.of(bench));
        when(sessionRepository.saveAndFlush(any(WorkoutSession.class))).thenAnswer(inv -> inv.getArgument(0));

        WorkoutSessionRequest req = WorkoutSessionRequest.builder()
                .sessionName("Push Day")
                .startedAt(Instant.parse("2026-12-21T08:00:00Z"))
                .durationMinutes(55)
                .totalVolumeKg(new BigDecimal("2400"))
                .sets(List.of(
                        ExerciseSetRequest.builder()
                                .id(UUID.randomUUID()) // must be ignored on create
                                .exercise(ExerciseRefDto.builder().id(exId).build())
                                .setNumber(1)
                                .setType("WORKING")
                                .weightKg(new BigDecimal("80"))
                                .reps(10)
                                .completed(true)
                                .build()
                ))
                .build();

        WorkoutSession saved = service.createSessionAtomic(userId, req, "idem-123");

        assertThat(saved.getUserId()).isEqualTo(userId);
        assertThat(saved.getIdempotencyKey()).isEqualTo("idem-123");
        assertThat(saved.getSets()).hasSize(1);
        assertThat(saved.getSets().get(0).getId()).isNull();
        assertThat(saved.getSets().get(0).getExercise()).isSameAs(bench);
        assertThat(saved.getSets().get(0).getSession()).isSameAs(saved);
        verify(sessionRepository).saveAndFlush(any(WorkoutSession.class));
    }

    @Test
    void createSessionAtomic_returnsExistingSessionForDuplicateIdempotencyKey() {
        UUID userId = UUID.randomUUID();
        WorkoutSession existing = WorkoutSession.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .idempotencyKey("idem-dup")
                .sessionName("Already Saved")
                .build();

        when(sessionRepository.findByUserIdAndIdempotencyKey(userId, "idem-dup"))
                .thenReturn(Optional.of(existing));

        WorkoutSessionRequest req = WorkoutSessionRequest.builder()
                .sessionName("Retry Attempt")
                .build();

        WorkoutSession result = service.createSessionAtomic(userId, req, "idem-dup");

        assertThat(result).isSameAs(existing);
        verify(sessionRepository, never()).saveAndFlush(any(WorkoutSession.class));
    }

    @Test
    void createSessionAtomic_fallsBackToExistingOnConcurrentIntegrityViolation() {
        UUID userId = UUID.randomUUID();
        WorkoutSession existing = WorkoutSession.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .idempotencyKey("idem-race")
                .build();

        when(sessionRepository.findByUserIdAndIdempotencyKey(userId, "idem-race"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(existing));
        when(sessionRepository.saveAndFlush(any(WorkoutSession.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate key"));

        WorkoutSessionRequest req = WorkoutSessionRequest.builder()
                .sessionName("Concurrent Attempt")
                .build();

        WorkoutSession result = service.createSessionAtomic(userId, req, "idem-race");

        assertThat(result).isSameAs(existing);
    }

    @Test
    void updateSessionAtomic_reconcilesDeletedUpdatedAndNewSets() {
        UUID userId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        UUID keepSetId = UUID.randomUUID();
        UUID removeSetId = UUID.randomUUID();
        UUID exId = UUID.randomUUID();
        Exercise squat = Exercise.builder().id(exId).name("Squat").custom(false).build();

        WorkoutSession existing = WorkoutSession.builder()
                .id(sessionId)
                .userId(userId)
                .startedAt(Instant.parse("2026-12-20T08:00:00Z"))
                .sets(new ArrayList<>())
                .build();
        existing.getSets().add(ExerciseSet.builder()
                .id(keepSetId)
                .session(existing)
                .exercise(squat)
                .setNumber(1)
                .weightKg(new BigDecimal("100"))
                .reps(5)
                .completed(true)
                .build());
        existing.getSets().add(ExerciseSet.builder()
                .id(removeSetId)
                .session(existing)
                .exercise(squat)
                .setNumber(2)
                .weightKg(new BigDecimal("100"))
                .reps(5)
                .completed(true)
                .build());

        when(sessionRepository.findByIdAndUserId(sessionId, userId)).thenReturn(Optional.of(existing));
        when(exerciseRepository.findById(exId)).thenReturn(Optional.of(squat));
        when(sessionRepository.saveAndFlush(any(WorkoutSession.class))).thenAnswer(inv -> inv.getArgument(0));

        WorkoutSessionRequest req = WorkoutSessionRequest.builder()
                .sessionName("Leg Day Updated")
                .durationMinutes(60)
                .totalVolumeKg(new BigDecimal("1150"))
                .sets(List.of(
                        ExerciseSetRequest.builder()
                                .id(keepSetId)
                                .exercise(ExerciseRefDto.builder().id(exId).build())
                                .setNumber(1)
                                .weightKg(new BigDecimal("110"))
                                .reps(5)
                                .completed(true)
                                .build(),
                        ExerciseSetRequest.builder()
                                .exercise(ExerciseRefDto.builder().id(exId).build())
                                .setNumber(2)
                                .weightKg(new BigDecimal("120"))
                                .reps(5)
                                .completed(true)
                                .build()
                ))
                .build();

        WorkoutSession updated = service.updateSessionAtomic(sessionId, userId, req);

        assertThat(updated.getSessionName()).isEqualTo("Leg Day Updated");
        assertThat(updated.getSets()).hasSize(2);
        assertThat(updated.getSets().get(0).getId()).isEqualTo(keepSetId);
        assertThat(updated.getSets().get(0).getWeightKg()).isEqualByComparingTo("110");
        assertThat(updated.getSets().get(1).getId()).isNull();
        assertThat(updated.getSets().get(1).getWeightKg()).isEqualByComparingTo("120");
    }

    @Test
    void updateSessionAtomic_rejectsSetIdFromAnotherSession() {
        UUID userId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        UUID foreignSetId = UUID.randomUUID();

        WorkoutSession existing = WorkoutSession.builder()
                .id(sessionId)
                .userId(userId)
                .sets(new ArrayList<>())
                .build();

        when(sessionRepository.findByIdAndUserId(sessionId, userId)).thenReturn(Optional.of(existing));

        WorkoutSessionRequest req = WorkoutSessionRequest.builder()
                .sessionName("Leg Day")
                .sets(List.of(
                        ExerciseSetRequest.builder()
                                .id(foreignSetId)
                                .exercise(ExerciseRefDto.builder().id(UUID.randomUUID()).build())
                                .setNumber(1)
                                .build()
                ))
                .build();

        assertThatThrownBy(() -> service.updateSessionAtomic(sessionId, userId, req))
                .isInstanceOf(ResourceNotFoundException.class);
        verify(sessionRepository, never()).saveAndFlush(any(WorkoutSession.class));
    }

    @Test
    void updateSessionAtomic_distinguishesOmittedClearedAndNumericRating() {
        UUID userId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        WorkoutSession existing = WorkoutSession.builder()
                .id(sessionId)
                .userId(userId)
                .rating(4)
                .sets(new ArrayList<>())
                .build();

        when(sessionRepository.findByIdAndUserId(sessionId, userId)).thenReturn(Optional.of(existing));
        when(sessionRepository.saveAndFlush(any(WorkoutSession.class))).thenAnswer(inv -> inv.getArgument(0));

        // Omitted rating leaves existing rating intact
        WorkoutSessionRequest omitted = new WorkoutSessionRequest();
        omitted.setSessionName("No Rating Change");
        WorkoutSession afterOmitted = service.updateSessionAtomic(sessionId, userId, omitted);
        assertThat(afterOmitted.getRating()).isEqualTo(4);

        // Explicit null clears rating
        WorkoutSessionRequest cleared = new WorkoutSessionRequest();
        cleared.setRating(null);
        WorkoutSession afterCleared = service.updateSessionAtomic(sessionId, userId, cleared);
        assertThat(afterCleared.getRating()).isNull();

        // Explicit numeric rating sets it
        WorkoutSessionRequest numeric = new WorkoutSessionRequest();
        numeric.setRating(5);
        WorkoutSession afterNumeric = service.updateSessionAtomic(sessionId, userId, numeric);
        assertThat(afterNumeric.getRating()).isEqualTo(5);
    }
}
