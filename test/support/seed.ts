import { DataSource } from 'typeorm';

import { insert } from './database';

export async function seedModule(db: DataSource) {
  const pathId = await insert(
    db,
    `INSERT INTO learning_paths (title, difficulty) VALUES ('Path', 'beginner')`,
  );
  const courseId = await insert(
    db,
    `INSERT INTO courses (learning_path_id, title) VALUES ($1, 'Course')`,
    [pathId],
  );

  return insert(
    db,
    `INSERT INTO modules (course_id, title) VALUES ($1, 'Module')`,
    [courseId],
  );
}
