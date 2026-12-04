package com.physiqo.workout.service;

import com.physiqo.common.exception.AuthenticationException;
import com.physiqo.common.exception.BusinessRuleException;
import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.common.exception.ValidationException;
import com.physiqo.workout.entity.Exercise;
import com.physiqo.workout.entity.Muscle;
import com.physiqo.workout.repository.ExerciseRepository;
import com.physiqo.workout.repository.ExerciseSetRepository;
import com.physiqo.workout.repository.MuscleRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ExerciseService {

    private final ExerciseRepository exerciseRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final MuscleRepository muscleRepository;

    @Transactional(readOnly = true)
    public List<Muscle> getMuscles(String group) {
        if (group != null && !group.isBlank()) {
            return muscleRepository.findByMuscleGroup(group.toUpperCase());
        }
        return muscleRepository.findAll();
    }

    @Transactional(readOnly = true)
    public Page<Exercise> searchExercises(String category, String equipment, String search, UUID userId, Pageable pageable) {
        String categoryParam = (category != null && !category.isBlank()) ? category.trim().toLowerCase() : null;
        String equipmentParam = (equipment != null && !equipment.isBlank()) ? equipment.trim().toLowerCase() : null;
        String searchParam = (search != null && !search.isBlank()) ? "%" + search.trim().toLowerCase() + "%" : null;
        return exerciseRepository.searchExercises(categoryParam, equipmentParam, searchParam, userId, pageable);
    }

    @Transactional(readOnly = true)
    public Exercise getExerciseById(UUID id) {
        return exerciseRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_EXERCISE, "Exercise not found: " + id));
    }

    @Transactional
    public Exercise createCustomExercise(UUID userId, Exercise exercise) {
        if (exercise.getName() == null || exercise.getName().isBlank()) {
            throw new ValidationException("Exercise name is required");
        }
        String trimmedName = exercise.getName().trim();
        boolean duplicate = exerciseRepository.findAccessibleByName(trimmedName, userId).stream()
                .anyMatch(e -> e.isCustom() && userId.equals(e.getCreatedBy()));
        if (duplicate) {
            throw new BusinessRuleException(ErrorCode.BUSINESS_RULE_VIOLATION, "You already created an exercise named: " + trimmedName);
        }

        exercise.setName(trimmedName);
        if (exercise.getCategory() == null || exercise.getCategory().isBlank()) {
            exercise.setCategory("COMPOUND");
        } else {
            exercise.setCategory(exercise.getCategory().trim().toUpperCase());
        }
        if (exercise.getEquipment() != null && !exercise.getEquipment().isBlank()) {
            exercise.setEquipment(exercise.getEquipment().trim().toUpperCase());
        }
        exercise.setId(null);
        exercise.setCustom(true);
        exercise.setCreatedBy(userId);
        return exerciseRepository.save(exercise);
    }

    @Transactional
    public Exercise updateCustomExercise(UUID id, UUID userId, Exercise updated) {
        Exercise exercise = exerciseRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_EXERCISE, "Exercise not found: " + id));

        if (!exercise.isCustom() || !userId.equals(exercise.getCreatedBy())) {
            throw new AuthenticationException(ErrorCode.FORBIDDEN, "Cannot edit system exercises or exercises owned by another user");
        }

        if (updated.getName() != null && !updated.getName().isBlank()) exercise.setName(updated.getName().trim());
        if (updated.getDescription() != null) exercise.setDescription(updated.getDescription());
        if (updated.getCategory() != null && !updated.getCategory().isBlank()) exercise.setCategory(updated.getCategory().trim().toUpperCase());
        if (updated.getEquipment() != null) exercise.setEquipment(updated.getEquipment().trim().toUpperCase());
        if (updated.getDifficulty() != null) exercise.setDifficulty(updated.getDifficulty().trim().toUpperCase());
        if (updated.getInstructions() != null) exercise.setInstructions(updated.getInstructions());

        return exerciseRepository.save(exercise);
    }

    @Transactional
    public void deleteCustomExercise(UUID id, UUID userId) {
        Exercise exercise = exerciseRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_EXERCISE, "Exercise not found: " + id));

        if (!exercise.isCustom() || !userId.equals(exercise.getCreatedBy())) {
            throw new AuthenticationException(ErrorCode.FORBIDDEN, "Cannot delete system exercises or exercises owned by another user");
        }

        if (exerciseSetRepository.existsByExerciseId(id)) {
            throw new BusinessRuleException(
                    ErrorCode.EXERCISE_IN_USE,
                    "Cannot delete exercise because it is referenced in logged workout sessions.");
        }

        try {
            exerciseRepository.delete(exercise);
            exerciseRepository.flush();
        } catch (DataIntegrityViolationException ex) {
            throw new BusinessRuleException(
                    ErrorCode.EXERCISE_IN_USE,
                    "Cannot delete exercise because it is referenced in workout plans or sessions.");
        }
    }
}
