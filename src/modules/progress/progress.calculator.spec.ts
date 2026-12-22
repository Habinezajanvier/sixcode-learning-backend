import { summarize } from './progress.calculator';

describe('summarize', () => {
  it('returns zero progress when there is nothing to complete', () => {
    expect(summarize([])).toEqual({
      totalLessons: 0,
      completedLessons: 0,
      totalExercises: 0,
      passedExercises: 0,
      percentage: 0,
    });
  });

  it('weighs lessons and exercises equally across groups', () => {
    const summary = summarize([
      {
        totalLessons: 4,
        completedLessons: 4,
        totalExercises: 2,
        passedExercises: 1,
      },
      {
        totalLessons: 3,
        completedLessons: 0,
        totalExercises: 1,
        passedExercises: 0,
      },
    ]);

    expect(summary).toMatchObject({
      totalLessons: 7,
      completedLessons: 4,
      totalExercises: 3,
      passedExercises: 1,
      percentage: 50,
    });
  });

  it('only reports 100 percent once everything is done', () => {
    const almost = summarize([
      {
        totalLessons: 200,
        completedLessons: 199,
        totalExercises: 0,
        passedExercises: 0,
      },
    ]);

    expect(almost.percentage).toBe(99);
  });
});
