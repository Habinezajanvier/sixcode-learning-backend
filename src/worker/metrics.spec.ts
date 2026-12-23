import { MetricsRegistry } from './metrics';

describe('MetricsRegistry', () => {
  it('renders counters, gauges and summaries in the Prometheus text format', () => {
    const registry = new MetricsRegistry();
    registry.define('jobs_total', 'counter', 'Jobs.');
    registry.define('busy', 'gauge', 'Busy.');
    registry.define('duration_seconds', 'summary', 'Duration.');

    registry.inc('jobs_total', { outcome: 'completed' });
    registry.inc('jobs_total', { outcome: 'completed' }, 2);
    registry.inc('jobs_total', { outcome: 'failed' });
    registry.set('busy', {}, 3);
    registry.observe('duration_seconds', { outcome: 'completed' }, 1.5);
    registry.observe('duration_seconds', { outcome: 'completed' }, 0.5);

    expect(registry.render()).toBe(
      [
        '# HELP jobs_total Jobs.',
        '# TYPE jobs_total counter',
        'jobs_total{outcome="completed"} 3',
        'jobs_total{outcome="failed"} 1',
        '# HELP busy Busy.',
        '# TYPE busy gauge',
        'busy 3',
        '# HELP duration_seconds Duration.',
        '# TYPE duration_seconds summary',
        'duration_seconds_sum{outcome="completed"} 2',
        'duration_seconds_count{outcome="completed"} 2',
        '',
      ].join('\n'),
    );
  });

  it('treats labels in any order as the same series', () => {
    const registry = new MetricsRegistry();
    registry.define('jobs_total', 'counter', 'Jobs.');

    registry.inc('jobs_total', { a: '1', b: '2' });
    registry.inc('jobs_total', { b: '2', a: '1' });

    expect(registry.value('jobs_total', { a: '1', b: '2' })).toBe(2);
  });

  it('escapes label values', () => {
    const registry = new MetricsRegistry();
    registry.define('m', 'counter', 'M.');

    registry.inc('m', { value: 'a"b\\c\nd' });

    expect(registry.render()).toContain('m{value="a\\"b\\\\c\\nd"} 1');
  });

  it('refuses metrics that were never defined', () => {
    expect(() => new MetricsRegistry().inc('missing')).toThrow(
      'Metric "missing" is not defined',
    );
  });
});
