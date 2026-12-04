package com.physiqo.nutrition.repository;

import com.physiqo.nutrition.entity.NutritionGoal;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface NutritionGoalRepository extends JpaRepository<NutritionGoal, UUID> {

    @Query("SELECT g FROM NutritionGoal g WHERE g.userId = :userId AND " +
           ":date >= g.effectiveFrom AND (g.effectiveTo IS NULL OR :date <= g.effectiveTo) " +
           "ORDER BY g.effectiveFrom DESC, g.createdAt DESC")
    List<NutritionGoal> findCurrentGoalsForUser(@Param("userId") UUID userId, @Param("date") LocalDate date);

    default Optional<NutritionGoal> findCurrentGoalForUser(UUID userId, LocalDate date) {
        return findCurrentGoalsForUser(userId, date).stream().findFirst();
    }

    List<NutritionGoal> findByUserIdAndEffectiveToIsNullOrderByEffectiveFromDesc(UUID userId);
}
