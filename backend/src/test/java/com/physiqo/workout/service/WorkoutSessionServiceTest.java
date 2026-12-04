package com.physiqo.workout.service;

import com.physiqo.common.exception.ResourceNotFoundException;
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

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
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
}
