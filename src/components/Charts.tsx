import { ArcElement, BarElement, CategoryScale, Chart as ChartJS, Filler, LinearScale, LineElement, PointElement, Tooltip, type ChartOptions } from 'chart.js';
import { useEffect, useState } from 'react';
import { Bar, Doughnut } from 'react-chartjs-2';
import { compactMoney, money } from '../lib/format';

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, LineElement, PointElement, Tooltip, Filler);

function useTheme() {
  const read = () => {
    const css = getComputedStyle(document.documentElement);
    return {
      text: css.getPropertyValue('--muted').trim() || '#667085',
      grid: css.getPropertyValue('--grid').trim() || 'rgba(0,0,0,.06)',
      font: 'Inter, system-ui, sans-serif'
    };
  };
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setTimeout(() => setTheme(read()), 50);
    mq.addEventListener('change', on);
    window.addEventListener('resize', on);
    window.addEventListener('et-theme', on);
    return () => {
      mq.removeEventListener('change', on);
      window.removeEventListener('resize', on);
      window.removeEventListener('et-theme', on);
    };
  }, []);
  return theme;
}

/** "#rrggbb" + opacity -> "#rrggbbaa" (canvas-safe, unlike color-mix). */
export function alpha(hex: string, opacity: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  return hex + Math.round(opacity * 255).toString(16).padStart(2, '0');
}

export interface Series {
  label: string;
  color: string;
  values: number[];
}

/** Grouped or single bars over labelled buckets (days, weeks, months). */
export function BarChart({ labels, series, height = 220, highlight, stacked }: { labels: string[]; series: Series[]; height?: number; highlight?: number; stacked?: boolean }) {
  const theme = useTheme();
  const options: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 350 },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${money(Number(ctx.raw))}` },
        bodyFont: { family: theme.font },
        titleFont: { family: theme.font }
      }
    },
    scales: {
      x: { stacked, grid: { display: false }, ticks: { color: theme.text, font: { family: theme.font, size: 11 }, maxRotation: 0, autoSkip: true, autoSkipPadding: 8 }, border: { display: false } },
      y: {
        stacked,
        beginAtZero: true,
        grid: { color: theme.grid },
        border: { display: false },
        ticks: { color: theme.text, font: { family: theme.font, size: 11 }, maxTicksLimit: 5, callback: (v) => compactMoney(Number(v)) }
      }
    }
  };

  return (
    <div style={{ height }} className="chart">
      <Bar
        options={options}
        data={{
          labels,
          datasets: series.map((s) => ({
            label: s.label,
            data: s.values,
            backgroundColor: s.values.map((_, i) => (highlight === undefined || highlight === i ? s.color : alpha(s.color, 0.4))),
            borderRadius: 6,
            borderSkipped: false,
            maxBarThickness: 28
          }))
        }}
      />
    </div>
  );
}

export function DonutChart({ labels, values, colors, center, sub, height = 210 }: { labels: string[]; values: number[]; colors: string[]; center: string; sub: string; height?: number }) {
  const theme = useTheme();
  return (
    <div className="donut" style={{ height }}>
      <Doughnut
        options={{
          responsive: true,
          maintainAspectRatio: false,
          cutout: '72%',
          animation: { duration: 350 },
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${money(Number(ctx.raw))}` }, bodyFont: { family: theme.font } }
          }
        }}
        data={{ labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 0, hoverOffset: 6 }] }}
      />
      <div className="donut-center">
        <strong>{center}</strong>
        <span>{sub}</span>
      </div>
    </div>
  );
}
