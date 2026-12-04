package com.physiqo.workout.service;

import com.physiqo.common.exception.ErrorCode;
import com.physiqo.common.exception.ResourceNotFoundException;
import com.physiqo.workout.entity.Exercise;
import com.physiqo.workout.entity.WorkoutDay;
import com.physiqo.workout.entity.WorkoutExercise;
import com.physiqo.workout.entity.WorkoutPlan;
import com.physiqo.workout.repository.ExerciseRepository;
import com.physiqo.workout.repository.WorkoutPlanRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class WorkoutPlanService {

    private final WorkoutPlanRepository planRepository;
    private final ExerciseRepository exerciseRepository;

    @Transactional
    public WorkoutPlan createPlan(UUID userId, WorkoutPlan plan) {
        if (plan.getName() == null || plan.getName().isBlank()) {
            throw new com.physiqo.common.exception.ValidationException("Workout plan name is required");
        }
        plan.setId(null);
        plan.setUserId(userId);
        if (plan.getActive() == null) {
            plan.setActive(true);
        }
        bindPlanDays(plan, plan.getDays(), userId);
        return planRepository.save(plan);
    }

    @Transactional(readOnly = true)
    public Page<WorkoutPlan> getPlans(UUID userId, Boolean active, Pageable pageable) {
        if (active != null) {
            return planRepository.findByUserIdAndActive(userId, active, pageable);
        }
        return planRepository.findByUserId(userId, pageable);
    }

    @Transactional(readOnly = true)
    public WorkoutPlan getPlanById(UUID id, UUID userId) {
        return planRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_PLAN, "Workout plan not found: " + id));
    }

    @Transactional
    public WorkoutPlan updatePlan(UUID id, UUID userId, WorkoutPlan updated) {
        WorkoutPlan plan = planRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_PLAN, "Workout plan not found: " + id));

        if (updated.getName() != null) plan.setName(updated.getName());
        if (updated.getDescription() != null) plan.setDescription(updated.getDescription());
        if (updated.getGoal() != null) plan.setGoal(updated.getGoal());
        if (updated.getDifficulty() != null) plan.setDifficulty(updated.getDifficulty());
        if (updated.getTargetFrequencyDays() != null) plan.setTargetFrequencyDays(updated.getTargetFrequencyDays());
        if (updated.getActive() != null) plan.setActive(updated.getActive());

        if (updated.getDays() != null) {
            plan.getDays().clear();
            bindPlanDays(plan, updated.getDays(), userId);
            plan.getDays().addAll(updated.getDays());
        }

        return planRepository.save(plan);
    }

    @Transactional
    public void deletePlan(UUID id, UUID userId) {
        WorkoutPlan plan = planRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException(ErrorCode.NOT_FOUND_WORKOUT_PLAN, "Workout plan not found: " + id));
        planRepository.delete(plan);
    }

    private void bindPlanDays(WorkoutPlan plan, java.util.List<WorkoutDay> days, UUID userId) {
        if (days == null) return;
        int dayIndex = 1;
        for (WorkoutDay day : days) {
            day.setId(null);
            day.setPlan(plan);
            if (day.getDayNumber() == null) {
                day.setDayNumber(dayIndex);
            }
            if (day.getName() == null || day.getName().isBlank()) {
                day.setName("Day " + day.getDayNumber());
            }
            if (day.getExercises() != null) {
                int order = 0;
                for (WorkoutExercise we : day.getExercises()) {
                    we.setId(null);
                    we.setDay(day);
                    if (we.getOrderIndex() == null) {
                        we.setOrderIndex(order);
                    }
                    if (we.getExercise() != null && we.getExercise().getId() != null) {
                        Exercise resolved = exerciseRepository.findById(we.getExercise().getId())
                                .filter(ex -> !ex.isCustom() || userId.equals(ex.getCreatedBy()))
                                .orElseThrow(() -> new ResourceNotFoundException(
                                        ErrorCode.NOT_FOUND_EXERCISE,
                                        "Exercise not found: " + we.getExercise().getId()));
                        we.setExercise(resolved);
                    }
                    order++;
                }
            }
            dayIndex++;
        }
    }
}
