-- V24: Seed Running and Walking cardio exercises

INSERT INTO exercises (id, name, description, category, equipment, difficulty, is_custom)
SELECT gen_random_uuid(), 'Running', 'Outdoor or track running tracked by distance (km), speed (km/h), and duration', 'CARDIO', 'BODYWEIGHT', 'BEGINNER', FALSE
WHERE NOT EXISTS (SELECT 1 FROM exercises WHERE LOWER(name) = 'running' AND is_custom = FALSE);

INSERT INTO exercises (id, name, description, category, equipment, difficulty, is_custom)
SELECT gen_random_uuid(), 'Walking', 'Outdoor or brisk walking tracked by distance (km), speed (km/h), and duration', 'CARDIO', 'BODYWEIGHT', 'BEGINNER', FALSE
WHERE NOT EXISTS (SELECT 1 FROM exercises WHERE LOWER(name) = 'walking' AND is_custom = FALSE);
