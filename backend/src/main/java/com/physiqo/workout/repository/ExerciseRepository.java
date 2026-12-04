package com.physiqo.workout.repository;

import com.physiqo.workout.entity.Exercise;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface ExerciseRepository extends JpaRepository<Exercise, UUID> {

    @Query(value = "SELECT e FROM Exercise e WHERE " +
           "(:category IS NULL OR LOWER(e.category) = :category OR LOWER(e.equipment) = :category) AND " +
           "(:equipment IS NULL OR LOWER(e.equipment) = :equipment) AND " +
           "(:search IS NULL OR LOWER(e.name) LIKE :search) AND " +
           "(e.custom = false OR (:userId IS NOT NULL AND e.createdBy = :userId))",
           countQuery = "SELECT count(e) FROM Exercise e WHERE " +
           "(:category IS NULL OR LOWER(e.category) = :category OR LOWER(e.equipment) = :category) AND " +
           "(:equipment IS NULL OR LOWER(e.equipment) = :equipment) AND " +
           "(:search IS NULL OR LOWER(e.name) LIKE :search) AND " +
           "(e.custom = false OR (:userId IS NOT NULL AND e.createdBy = :userId))")
    Page<Exercise> searchExercises(
            @Param("category") String category,
            @Param("equipment") String equipment,
            @Param("search") String search,
            @Param("userId") UUID userId,
            Pageable pageable);

    Optional<Exercise> findByIdAndCreatedBy(UUID id, UUID createdBy);

    @Query("SELECT e FROM Exercise e WHERE LOWER(e.name) = LOWER(:name) AND (e.custom = false OR e.createdBy = :userId)")
    List<Exercise> findAccessibleByName(@Param("name") String name, @Param("userId") UUID userId);
}
