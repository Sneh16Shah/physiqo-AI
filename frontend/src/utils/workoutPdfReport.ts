import type { CompletedSession, SessionSetItem } from '../features/workouts/components/WorkoutHistoryTab';
import type { WorkoutPlan } from '../features/workouts/components/WorkoutPlansTab';

interface ReportInput {
  sessions: CompletedSession[];
  plans?: WorkoutPlan[];
}

const PAGE_WIDTH = 595.28; // A4 width in pt
const PAGE_HEIGHT = 841.89; // A4 height in pt
const MARGIN_X = 40;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 44;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 515.28 pt

const encoder = new TextEncoder();

const sanitizePdfText = (input: string): string => {
  if (!input) return '';
  return input
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u2605/g, '*')
    .replace(/\u00D7/g, 'x')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const escapePdfLiteral = (text: string): string =>
  sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

const estimateTextWidth = (text: string, fontSize: number, bold = false): number => {
  const factor = bold ? 0.56 : 0.51;
  return sanitizePdfText(text).length * fontSize * factor;
};

const wrapText = (text: string, maxWidth: number, fontSize: number, bold = false): string[] => {
  const clean = sanitizePdfText(text);
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTextWidth(candidate, fontSize, bold) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (estimateTextWidth(word, fontSize, bold) <= maxWidth) {
        current = word;
      } else {
        let slice = '';
        for (const ch of word) {
          if (estimateTextWidth(slice + ch, fontSize, bold) > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
};

class PdfCanvas {
  private pages: string[][] = [];
  private currentOps: string[] = [];
  private cursorY = PAGE_HEIGHT - MARGIN_TOP;

  constructor() {
    this.startNewPage();
  }

  startNewPage(): void {
    if (this.currentOps.length > 0) {
      this.pages.push(this.currentOps);
    }
    this.currentOps = [];
    this.cursorY = PAGE_HEIGHT - MARGIN_TOP;
  }

  get y(): number {
    return this.cursorY;
  }

  set y(val: number) {
    this.cursorY = val;
  }

  ensureSpace(requiredHeight: number, onNewPage?: () => void): void {
    if (this.cursorY - requiredHeight < MARGIN_BOTTOM) {
      this.startNewPage();
      if (onNewPage) onNewPage();
    }
  }

  drawRect(x: number, yBottom: number, width: number, height: number, fillRgb?: [number, number, number], strokeRgb?: [number, number, number]): void {
    const ops: string[] = [];
    if (fillRgb) {
      ops.push(`${fillRgb[0]} ${fillRgb[1]} ${fillRgb[2]} rg`);
    }
    if (strokeRgb) {
      ops.push(`${strokeRgb[0]} ${strokeRgb[1]} ${strokeRgb[2]} RG`);
      ops.push('0.6 w');
    }
    ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re`);
    if (fillRgb && strokeRgb) {
      ops.push('B');
    } else if (fillRgb) {
      ops.push('f');
    } else {
      ops.push('S');
    }
    this.currentOps.push(ops.join('\n'));
  }

  drawLine(x1: number, y1: number, x2: number, y2: number, rgb: [number, number, number] = [0.82, 0.85, 0.89], width = 0.6): void {
    this.currentOps.push(
      `${rgb[0]} ${rgb[1]} ${rgb[2]} RG\n${width} w\n${x1.toFixed(2)} ${y1.toFixed(2)} m\n${x2.toFixed(2)} ${y2.toFixed(2)} l\nS`
    );
  }

  drawText(
    text: string,
    x: number,
    y: number,
    options: { size?: number; bold?: boolean; rgb?: [number, number, number] } = {}
  ): void {
    const size = options.size ?? 10;
    const font = options.bold ? '/F2' : '/F1';
    const rgb = options.rgb ?? [0.1, 0.12, 0.16];
    const safe = escapePdfLiteral(text);
    this.currentOps.push(
      `BT\n${font} ${size} Tf\n${rgb[0]} ${rgb[1]} ${rgb[2]} rg\n1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm\n(${safe}) Tj\nET`
    );
  }

  finalizePages(footerLabel: string): string[] {
    if (this.currentOps.length > 0) {
      this.pages.push(this.currentOps);
      this.currentOps = [];
    }
    const total = this.pages.length;
    return this.pages.map((ops, index) => {
      const footerOps = [
        `0.82 0.85 0.89 RG\n0.5 w\n${MARGIN_X.toFixed(2)} ${(MARGIN_BOTTOM - 10).toFixed(2)} m\n${(PAGE_WIDTH - MARGIN_X).toFixed(2)} ${(MARGIN_BOTTOM - 10).toFixed(2)} l\nS`,
        `BT\n/F1 8 Tf\n0.45 0.49 0.56 rg\n1 0 0 1 ${MARGIN_X.toFixed(2)} ${(MARGIN_BOTTOM - 22).toFixed(2)} Tm\n(${escapePdfLiteral(footerLabel)}) Tj\nET`,
        `BT\n/F1 8 Tf\n0.45 0.49 0.56 rg\n1 0 0 1 ${(PAGE_WIDTH - MARGIN_X - 58).toFixed(2)} ${(MARGIN_BOTTOM - 22).toFixed(2)} Tm\n(${escapePdfLiteral(`Page ${index + 1} of ${total}`)}) Tj\nET`,
      ];
      return [...ops, ...footerOps].join('\n');
    });
  }
}

const buildPdfBytes = (pageStreams: string[]): Uint8Array => {
  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold
  const firstPageObjId = 5;
  const pageObjIds: number[] = [];

  for (let i = 0; i < pageStreams.length; i++) {
    pageObjIds.push(firstPageObjId + i * 2);
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageStreams.length} >>\nendobj\n`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');

  for (let i = 0; i < pageStreams.length; i++) {
    const pageId = firstPageObjId + i * 2;
    const contentId = pageId + 1;
    const stream = pageStreams[i] ?? '';
    const streamLength = encoder.encode(stream).length;

    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamLength} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }

  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    const offset = offsets[i] ?? 0;
    pdf += `${offset.toString().padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return encoder.encode(pdf);
};

const isWarmupSet = (s: SessionSetItem): boolean =>
  (s.setType || 'WORKING').trim().toUpperCase() === 'WARMUP';

const isAssistedSet = (s: SessionSetItem): boolean =>
  (s.setType || 'WORKING').trim().toUpperCase() === 'ASSISTED';

const isCardioSet = (s: SessionSetItem): boolean => {
  const n = (s.exercise?.name || '').toLowerCase();
  return (
    n.includes('treadmill') ||
    n.includes('cycle') ||
    n.includes('step up') ||
    n.includes('step down') ||
    n.includes('cardio') ||
    (s.durationSeconds != null && s.durationSeconds > 0 && (Number(s.weightKg) || 0) === 0)
  );
};

const groupAndSortSetsByExercise = (sets: SessionSetItem[]): SessionSetItem[] => {
  const buckets = new Map<string, SessionSetItem[]>();
  for (const s of sets) {
    const key = s.exercise?.name?.trim() || 'Exercise';
    const list = buckets.get(key) || [];
    list.push(s);
    buckets.set(key, list);
  }
  const ordered: SessionSetItem[] = [];
  for (const list of buckets.values()) {
    list.sort((a, b) => {
      const aWarm = isWarmupSet(a) ? 0 : 1;
      const bWarm = isWarmupSet(b) ? 0 : 1;
      const numDiff = (a.setNumber ?? 0) - (b.setNumber ?? 0);
      return numDiff !== 0 ? numDiff : aWarm - bWarm;
    });
    ordered.push(...list);
  }
  return ordered;
};

const computeSessionVolume = (sess: CompletedSession): number => {
  if (sess.sets && sess.sets.length > 0) {
    return sess.sets.reduce((acc, s) => {
      if (!s.completed || isWarmupSet(s) || isAssistedSet(s) || isCardioSet(s)) return acc;
      return acc + (Number(s.weightKg) || 0) * (Number(s.reps) || 0);
    }, 0);
  }
  if (sess.totalVolumeKg != null && Number(sess.totalVolumeKg) > 0) {
    return Number(sess.totalVolumeKg);
  }
  return 0;
};

const formatDayAndDate = (iso?: string): string => {
  if (!iso) return 'Date not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const datePart = d.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart} (${timePart})`;
};

export const generateWorkoutSummaryPdfBytes = ({ sessions, plans = [] }: ReportInput): Uint8Array => {
  const pdf = new PdfCanvas();
  const generatedStr = new Date().toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const drawReportBanner = (title: string, subtitle: string) => {
    pdf.drawRect(MARGIN_X, pdf.y - 46, CONTENT_WIDTH, 46, [0.06, 0.25, 0.24]);
    pdf.drawText(title, MARGIN_X + 14, pdf.y - 19, { size: 14, bold: true, rgb: [1, 1, 1] });
    pdf.drawText(subtitle, MARGIN_X + 14, pdf.y - 35, { size: 8.5, rgb: [0.8, 0.95, 0.92] });
    pdf.y -= 58;
  };

  if (sessions.length === 0) {
    drawReportBanner(
      'PhysiqLab - Exercise Summary Report',
      `Generated on ${generatedStr}  |  0 Completed Sessions`
    );
    pdf.drawRect(MARGIN_X, pdf.y - 42, CONTENT_WIDTH, 42, [0.97, 0.98, 0.99], [0.85, 0.88, 0.91]);
    pdf.drawText('No completed workout sessions recorded yet.', MARGIN_X + 12, pdf.y - 18, { size: 10, bold: true });
    pdf.drawText(
      'Finish an active workout session or log sets in Workout History to generate detailed exercise tables.',
      MARGIN_X + 12,
      pdf.y - 32,
      { size: 8.5, rgb: [0.35, 0.39, 0.45] }
    );
    pdf.y -= 56;
  } else {
    const totalMinutes = sessions.reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);
    const totalVolume = Math.round(sessions.reduce((sum, s) => sum + computeSessionVolume(s), 0));
    const totalSets = sessions.reduce((sum, s) => sum + (s.sets?.length || 0), 0);

    sessions.forEach((sess, idx) => {
      if (idx > 0) {
        pdf.startNewPage();
      }

      drawReportBanner(
        'PhysiqLab - Exercise Summary Report',
        idx === 0
          ? `Generated: ${generatedStr}  |  Sessions: ${sessions.length}  |  Total Time: ${totalMinutes} ${totalMinutes === 1 ? 'minute' : 'minutes'}  |  Cumulative Volume: ${totalVolume.toLocaleString()} kg  |  Logged Sets: ${totalSets}`
          : `Session ${idx + 1} of ${sessions.length}  |  Generated: ${generatedStr}`
      );

      const workoutType = sess.sessionName?.trim() || 'Workout Session';
      const dayAndDate = formatDayAndDate(sess.startedAt);
      const sessionVolume = Math.round(computeSessionVolume(sess));
      const rawSets: SessionSetItem[] = sess.sets || [];
      const sets = groupAndSortSetsByExercise(rawSets);
      const workingCompletedSets = sets.filter((s) => s.completed && !isWarmupSet(s));
      const warmupSets = sets.filter((s) => isWarmupSet(s));
      const totalReps = workingCompletedSets.reduce((sum, s) => sum + (Number(s.reps) || 0), 0);

      // Session Header Card
      const notesLines = sess.notes ? wrapText(sess.notes, CONTENT_WIDTH - 95, 9) : [];
      const cardHeight = 96 + (notesLines.length > 0 ? notesLines.length * 12 + 6 : 0);
      pdf.drawRect(MARGIN_X, pdf.y - cardHeight, CONTENT_WIDTH, cardHeight, [0.97, 0.98, 0.99], [0.82, 0.85, 0.89]);

      let rowY = pdf.y - 18;
      pdf.drawText('TYPE OF WORKOUT:', MARGIN_X + 12, rowY, { size: 9, bold: true, rgb: [0.05, 0.45, 0.42] });
      pdf.drawText(workoutType, MARGIN_X + 122, rowY, { size: 11, bold: true, rgb: [0.08, 0.1, 0.14] });

      rowY -= 18;
      pdf.drawText('DAY & DATE:', MARGIN_X + 12, rowY, { size: 9, bold: true, rgb: [0.35, 0.39, 0.45] });
      pdf.drawText(dayAndDate, MARGIN_X + 122, rowY, { size: 9.5, bold: true });

      rowY -= 18;
      pdf.drawText('DURATION:', MARGIN_X + 12, rowY, { size: 9, bold: true, rgb: [0.35, 0.39, 0.45] });
      pdf.drawText(
      `${sess.durationMinutes ?? 0} ${(sess.durationMinutes ?? 0) === 1 ? 'minute' : 'minutes'}`,
      MARGIN_X + 122,
      rowY,
      { size: 9.5 }
    );
      pdf.drawText('TOTAL VOLUME:', MARGIN_X + 250, rowY, { size: 9, bold: true, rgb: [0.35, 0.39, 0.45] });
      pdf.drawText(sessionVolume > 0 ? `${sessionVolume.toLocaleString()} kg` : 'N/A', MARGIN_X + 340, rowY, {
        size: 9.5,
        bold: true,
        rgb: [0.05, 0.45, 0.32],
      });

      rowY -= 18;
      pdf.drawText('WORKING SETS:', MARGIN_X + 12, rowY, { size: 9, bold: true, rgb: [0.35, 0.39, 0.45] });
      pdf.drawText(
        `${workingCompletedSets.length} working (${warmupSets.length} warm-up, ${sets.length} total)  |  ${totalReps} working reps`,
        MARGIN_X + 122,
        rowY,
        { size: 9.5 }
      );
      pdf.drawText('RATING:', MARGIN_X + 350, rowY, { size: 9, bold: true, rgb: [0.35, 0.39, 0.45] });
      pdf.drawText(sess.rating ? `${sess.rating} / 5` : 'Unrated', MARGIN_X + 402, rowY, { size: 9.5 });

      if (notesLines.length > 0) {
        rowY -= 18;
        pdf.drawText('NOTES:', MARGIN_X + 12, rowY, { size: 9, bold: true, rgb: [0.35, 0.39, 0.45] });
        notesLines.forEach((line, lIdx) => {
          pdf.drawText(line, MARGIN_X + 122, rowY - lIdx * 12, { size: 9, rgb: [0.22, 0.25, 0.3] });
        });
      }

      pdf.y -= cardHeight + 16;

      // Exercise Sets & Reps Table
      pdf.drawText('Exercise Sets & Reps Breakdown', MARGIN_X, pdf.y, { size: 11, bold: true });
      pdf.y -= 14;

      const setCol = {
        exercise: { label: 'Exercise', width: 175, x: MARGIN_X },
        set: { label: 'Set', width: 35, x: MARGIN_X + 175 },
        type: { label: 'Type', width: 65, x: MARGIN_X + 210 },
        weight: { label: 'Weight (kg)', width: 70, x: MARGIN_X + 275 },
        reps: { label: 'Reps', width: 45, x: MARGIN_X + 345 },
        volume: { label: 'Volume (kg)', width: 65, x: MARGIN_X + 390 },
        status: { label: 'Status', width: 60.28, x: MARGIN_X + 455 },
      };
      const cols = Object.values(setCol);

      const drawSetTableHeader = () => {
        pdf.drawRect(MARGIN_X, pdf.y - 22, CONTENT_WIDTH, 22, [0.12, 0.16, 0.23]);
        cols.forEach((c) => {
          pdf.drawText(c.label, c.x + 6, pdf.y - 14.5, { size: 8.5, bold: true, rgb: [1, 1, 1] });
        });
        pdf.y -= 22;
      };

      if (sets.length === 0) {
        drawSetTableHeader();
        pdf.drawRect(MARGIN_X, pdf.y - 28, CONTENT_WIDTH, 28, [1, 1, 1], [0.85, 0.88, 0.91]);
        pdf.drawText(
          'No individual exercise sets logged for this session. Edit this session in History to add sets and reps.',
          MARGIN_X + 8,
          pdf.y - 17,
          { size: 8.5, rgb: [0.4, 0.45, 0.52] }
        );
        pdf.y -= 36;
      } else {
        drawSetTableHeader();

        sets.forEach((s, rowIdx) => {
          const exName = s.exercise?.name || 'Exercise';
          const exLines = wrapText(exName, setCol.exercise.width - 12, 8.5);
          const rowHeight = Math.max(20, exLines.length * 11 + 8);

          pdf.ensureSpace(rowHeight + 10, () => {
            pdf.drawText(`${workoutType} - ${dayAndDate} (cont.)`, MARGIN_X, pdf.y, {
              size: 9,
              bold: true,
              rgb: [0.35, 0.39, 0.45],
            });
            pdf.y -= 14;
            drawSetTableHeader();
          });

          const bg: [number, number, number] = rowIdx % 2 === 0 ? [1, 1, 1] : [0.97, 0.98, 0.99];
          pdf.drawRect(MARGIN_X, pdf.y - rowHeight, CONTENT_WIDTH, rowHeight, bg, [0.86, 0.89, 0.92]);

          const warmup = isWarmupSet(s);
          const assisted = isAssistedSet(s);
          const cardio = isCardioSet(s);
          const weightNum = Number(s.weightKg) || 0;
          const repsNum = Number(s.reps) || 0;
          const volNum = warmup || assisted || cardio ? 0 : Math.round(weightNum * repsNum);
          const textTopY = pdf.y - 13;

          exLines.forEach((line, lineIdx) => {
            pdf.drawText(line, setCol.exercise.x + 6, textTopY - lineIdx * 11, { size: 8.5, bold: true });
          });
          pdf.drawText(String(s.setNumber ?? rowIdx + 1), setCol.set.x + 6, textTopY, { size: 8.5 });
          pdf.drawText(
            warmup ? 'WARMUP' : assisted ? 'ASSISTED' : cardio ? 'CARDIO' : s.setType || 'WORKING',
            setCol.type.x + 6,
            textTopY,
            {
              size: 8,
              bold: warmup || assisted,
              rgb: warmup
                ? [0.75, 0.4, 0.05]
                : assisted
                ? [0.05, 0.45, 0.72]
                : [0.35, 0.39, 0.45],
            }
          );
          const durationMin = s.durationSeconds ? Math.round((s.durationSeconds / 60) * 10) / 10 : 0;
          const weightLabel = cardio
            ? s.notes
              ? s.notes
              : durationMin > 0
              ? `${durationMin} min`
              : 'Cardio'
            : assisted
            ? `-${weightNum} kg`
            : `${weightNum} kg`;
          pdf.drawText(
            cardio ? (durationMin > 0 ? `${durationMin} min` : 'Cardio') : weightLabel,
            setCol.weight.x + 6,
            textTopY,
            { size: 8.5 }
          );
          pdf.drawText(cardio && repsNum === 0 ? '-' : String(repsNum), setCol.reps.x + 6, textTopY, { size: 8.5 });
          pdf.drawText(
            warmup ? 'Warm-up' : assisted ? 'Assisted' : cardio ? (s.notes ? 'Cardio' : '-') : `${volNum.toLocaleString()} kg`,
            setCol.volume.x + 6,
            textTopY,
            {
              size: 8.5,
              rgb: warmup || assisted || cardio ? [0.55, 0.58, 0.64] : [0.1, 0.12, 0.16],
            }
          );
          pdf.drawText(s.completed ? 'Done' : 'Skipped', setCol.status.x + 6, textTopY, {
            size: 8.5,
            bold: true,
            rgb: s.completed ? [0.05, 0.48, 0.32] : [0.65, 0.35, 0.1],
          });

          pdf.y -= rowHeight;
        });

        // Per-Exercise Totals Table (ideal for AI trend & progression analysis)
        const grouped = new Map<
          string,
          { sets: number; completedSets: number; totalReps: number; maxWeight: number; volume: number }
        >();
        for (const s of sets) {
          const name = s.exercise?.name || 'Exercise';
          const entry = grouped.get(name) || { sets: 0, completedSets: 0, totalReps: 0, maxWeight: 0, volume: 0 };
          const w = Number(s.weightKg) || 0;
          const r = Number(s.reps) || 0;
          const warmup = isWarmupSet(s);
          entry.sets += 1;
          if (s.completed && !warmup) {
            entry.completedSets += 1;
            entry.totalReps += r;
            if (!isAssistedSet(s) && !isCardioSet(s)) {
              entry.maxWeight = Math.max(entry.maxWeight, w);
              entry.volume += w * r;
            }
          }
          grouped.set(name, entry);
        }

        pdf.y -= 16;
        pdf.ensureSpace(46 + grouped.size * 20);
        pdf.drawText('Per-Exercise Totals', MARGIN_X, pdf.y, { size: 10.5, bold: true });
        pdf.y -= 14;

        const sumCol = {
          exercise: { label: 'Exercise', width: 215, x: MARGIN_X },
          sets: { label: 'Completed Sets', width: 85, x: MARGIN_X + 215 },
          reps: { label: 'Total Reps', width: 70, x: MARGIN_X + 300 },
          peak: { label: 'Peak Weight', width: 70, x: MARGIN_X + 370 },
          volume: { label: 'Exercise Volume', width: 75.28, x: MARGIN_X + 440 },
        };
        const sumCols = Object.values(sumCol);

        pdf.drawRect(MARGIN_X, pdf.y - 20, CONTENT_WIDTH, 20, [0.06, 0.32, 0.3]);
        sumCols.forEach((c) => {
          pdf.drawText(c.label, c.x + 6, pdf.y - 13.5, { size: 8.5, bold: true, rgb: [1, 1, 1] });
        });
        pdf.y -= 20;

        let gIdx = 0;
        grouped.forEach((agg, name) => {
          pdf.ensureSpace(22);
          const bg: [number, number, number] = gIdx % 2 === 0 ? [1, 1, 1] : [0.97, 0.98, 0.99];
          pdf.drawRect(MARGIN_X, pdf.y - 20, CONTENT_WIDTH, 20, bg, [0.86, 0.89, 0.92]);
          const ty = pdf.y - 13;
          const shortName = wrapText(name, sumCol.exercise.width - 12, 8.5, true)[0] ?? name;
          pdf.drawText(shortName, sumCol.exercise.x + 6, ty, { size: 8.5, bold: true });
          pdf.drawText(`${agg.completedSets} / ${agg.sets}`, sumCol.sets.x + 6, ty, { size: 8.5 });
          pdf.drawText(String(agg.totalReps), sumCol.reps.x + 6, ty, { size: 8.5 });
          pdf.drawText(`${agg.maxWeight} kg`, sumCol.peak.x + 6, ty, { size: 8.5 });
          pdf.drawText(`${Math.round(agg.volume).toLocaleString()} kg`, sumCol.volume.x + 6, ty, { size: 8.5, bold: true });
          pdf.y -= 20;
          gIdx += 1;
        });
      }
    });
  }

  // Append active workout plans context page if plans exist
  if (plans.length > 0) {
    if (sessions.length > 0) {
      pdf.startNewPage();
      drawReportBanner('PhysiqLab - Configured Workout Plans & Goals', `Total Plans: ${plans.length}  |  Generated: ${generatedStr}`);
    } else {
      pdf.drawText('Configured Workout Plans & Goals', MARGIN_X, pdf.y, { size: 11, bold: true });
      pdf.y -= 14;
    }

    plans.forEach((plan) => {
      const descLines = wrapText(plan.description || 'Custom workout routine split', CONTENT_WIDTH - 24, 8.5);
      const boxH = 42 + descLines.length * 12;
      pdf.ensureSpace(boxH + 10);
      pdf.drawRect(MARGIN_X, pdf.y - boxH, CONTENT_WIDTH, boxH, [0.97, 0.98, 0.99], [0.82, 0.85, 0.89]);
      pdf.drawText(plan.name, MARGIN_X + 12, pdf.y - 16, { size: 10.5, bold: true });
      pdf.drawText(
        `Frequency: ${plan.targetFrequencyDays ?? 4} days/week  |  Status: ${plan.active ? 'Active' : 'Inactive'}${plan.goal ? `  |  Goal: ${plan.goal}` : ''}${plan.difficulty ? `  |  Level: ${plan.difficulty}` : ''}`,
        MARGIN_X + 12,
        pdf.y - 30,
        { size: 8.5, rgb: [0.05, 0.45, 0.42] }
      );
      descLines.forEach((line, i) => {
        pdf.drawText(line, MARGIN_X + 12, pdf.y - 44 - i * 12, { size: 8.5, rgb: [0.3, 0.34, 0.4] });
      });
      pdf.y -= boxH + 10;
    });
  }

  const pageStreams = pdf.finalizePages(`PhysiqLab Exercise Summary Report  |  Exported ${generatedStr}`);
  return buildPdfBytes(pageStreams);
};

export const downloadWorkoutSummaryPdf = (input: ReportInput, filename?: string): void => {
  const bytes = generateWorkoutSummaryPdfBytes(input);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().split('T')[0];
  link.href = url;
  link.download = filename || `physiqlab-exercise-summary-${today}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
