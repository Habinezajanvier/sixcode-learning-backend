export type MetricKind = 'counter' | 'gauge' | 'summary';
export type Labels = Record<string, string>;

interface Series {
  labels: Labels;
  value: number;
  count: number;
}

interface Family {
  kind: MetricKind;
  help: string;
  series: Map<string, Series>;
}

export class MetricsRegistry {
  private readonly families = new Map<string, Family>();

  define(name: string, kind: MetricKind, help: string) {
    this.families.set(name, { kind, help, series: new Map() });
  }

  inc(name: string, labels: Labels = {}, by = 1) {
    this.series(name, labels).value += by;
  }

  set(name: string, labels: Labels, value: number) {
    this.series(name, labels).value = value;
  }

  observe(name: string, labels: Labels, value: number) {
    const series = this.series(name, labels);
    series.value += value;
    series.count += 1;
  }

  value(name: string, labels: Labels = {}) {
    return this.family(name).series.get(key(labels))?.value ?? 0;
  }

  render() {
    const lines: string[] = [];

    for (const [name, family] of this.families) {
      lines.push(`# HELP ${name} ${family.help}`);
      lines.push(`# TYPE ${name} ${family.kind}`);

      for (const series of family.series.values()) {
        const labels = format(series.labels);

        if (family.kind === 'summary') {
          lines.push(`${name}_sum${labels} ${series.value}`);
          lines.push(`${name}_count${labels} ${series.count}`);
        } else {
          lines.push(`${name}${labels} ${series.value}`);
        }
      }
    }

    return `${lines.join('\n')}\n`;
  }

  private series(name: string, labels: Labels) {
    const family = this.family(name);
    const id = key(labels);
    let series = family.series.get(id);

    if (!series) {
      series = { labels, value: 0, count: 0 };
      family.series.set(id, series);
    }

    return series;
  }

  private family(name: string) {
    const family = this.families.get(name);
    if (!family) throw new Error(`Metric "${name}" is not defined`);

    return family;
  }
}

function key(labels: Labels) {
  return JSON.stringify(
    Object.entries(labels).sort(([a], [b]) => a.localeCompare(b)),
  );
}

function format(labels: Labels) {
  const pairs = Object.entries(labels).map(
    ([name, value]) => `${name}="${escape(value)}"`,
  );

  return pairs.length ? `{${pairs.join(',')}}` : '';
}

function escape(value: string) {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n');
}
