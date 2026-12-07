-- V22: Seed cardio exercises (Treadmill, Stationary Cycle, Step Up / Step Down)

INSERT INTO exercises (id, name, description, category, equipment, difficulty, is_custom)
SELECT gen_random_uuid(), 'Treadmill', 'Treadmill walking, incline walk, or running with incline, speed, and time tracking', 'CARDIO', 'MACHINE', 'BEGINNER', FALSE
WHERE NOT EXISTS (SELECT 1 FROM exercises WHERE LOWER(name) = 'treadmill' AND is_custom = FALSE);

INSERT INTO exercises (id, name, description, category, equipment, difficulty, is_custom)
SELECT gen_random_uuid(), 'Stationary Cycle', 'Indoor cycling session tracked by duration', 'CARDIO', 'MACHINE', 'BEGINNER', FALSE
WHERE NOT EXISTS (SELECT 1 FROM exercises WHERE LOWER(name) = 'stationary cycle' AND is_custom = FALSE);

INSERT INTO exercises (id, name, description, category, equipment, difficulty, is_custom)
SELECT gen_random_uuid(), 'Step Up / Step Down', 'Step-up and step-down cardio conditioning tracked by time or steps', 'CARDIO', 'BODYWEIGHT', 'BEGINNER', FALSE
WHERE NOT EXISTS (SELECT 1 FROM exercises WHERE LOWER(name) = 'step up / step down' AND is_custom = FALSE);
