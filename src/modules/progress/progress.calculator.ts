export interface ProgressCounts {
  totalLessons: number;
  completedLessons: number;
  totalExercises: number;
  passedExercises: number;
}

export interface ProgressSummary extends ProgressCounts {
  percentage: number;
}

export function summarize(counts: ProgressCounts[]): ProgressSummary {
  const total = counts.reduce<ProgressCounts>(
    (sum, item) => ({
      totalLessons: sum.totalLessons + item.totalLessons,
      completedLessons: sum.completedLessons + item.completedLessons,
      totalExercises: sum.totalExercises + item.totalExercises,
      passedExercises: sum.passedExercises + item.passedExercises,
    }),
    {
      totalLessons: 0,
      completedLessons: 0,
      totalExercises: 0,
      passedExercises: 0,
    },
  );

  const items = total.totalLessons + total.totalExercises;
  const done = total.completedLessons + total.passedExercises;

  return {
    ...total,
    percentage: items ? Math.floor((done / items) * 100) : 0,
  };
}
