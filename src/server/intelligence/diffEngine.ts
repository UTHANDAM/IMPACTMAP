import type { ChangeEvent, DiffLine, NumericDelta } from '../../shared/types';

export interface ComputedDiff {
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  numericDeltas: NumericDelta[];
  detectedChanges: Array<{
    changeCategory: ChangeEvent['changeCategory'];
    severity: ChangeEvent['severity'];
    sectionTitle: string;
    oldText: string;
    newText: string;
    numericDelta: NumericDelta | null;
    semanticSummary: string;
  }>;
}

const NUMERIC_UNIT_REGEX =
  /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(concurrent\s+users?|users?|requests?\/(?:s|sec|min|minute)|req\/(?:s|sec|min)|ms|milliseconds?|seconds?|s\b|minutes?|mins?|hours?|hrs?|days?|%|percent|GB|MB|KB|connections?|vCPU|threads?|retries?)/gi;

export function extractNumericExpressions(text: string): Array<{ raw: string; value: number; unit: string }> {
  const results: Array<{ raw: string; value: number; unit: string }> = [];
  let match: RegExpExecArray | null;
  const regex = new RegExp(NUMERIC_UNIT_REGEX.source, 'gi');
  while ((match = regex.exec(text)) !== null) {
    const numStr = match[1].replace(/,/g, '');
    const value = Number(numStr);
    if (!Number.isNaN(value)) {
      results.push({
        raw: match[0].trim(),
        value,
        unit: normalizeUnit(match[2]),
      });
    }
  }
  return results;
}

function normalizeUnit(unit: string): string {
  const lower = unit.toLowerCase().trim();
  if (lower.startsWith('concurrent user')) return 'concurrent users';
  if (lower.startsWith('user')) return 'users';
  if (lower === 'ms' || lower.startsWith('millisecond')) return 'ms';
  if (lower === 's' || lower.startsWith('second')) return 'seconds';
  if (lower.startsWith('min')) return 'minutes';
  if (lower.startsWith('hr') || lower.startsWith('hour')) return 'hours';
  if (lower.startsWith('day')) return 'days';
  if (lower === '%' || lower === 'percent') return '%';
  if (lower.startsWith('connection')) return 'connections';
  return lower;
}

function convertToComparableUnit(value: number, unit: string): { value: number; canonicalUnit: string } {
  if (unit === 'hours') return { value: value * 60, canonicalUnit: 'minutes' };
  if (unit === 'seconds') return { value: value / 60, canonicalUnit: 'minutes' };
  if (unit === 'days') return { value: value * 1440, canonicalUnit: 'minutes' };
  return { value, canonicalUnit: unit };
}

export function detectNumericDeltas(oldLine: string, newLine: string): NumericDelta[] {
  const oldNums = extractNumericExpressions(oldLine);
  const newNums = extractNumericExpressions(newLine);
  const deltas: NumericDelta[] = [];

  for (const oldItem of oldNums) {
    const oldNorm = convertToComparableUnit(oldItem.value, oldItem.unit);
    for (const newItem of newNums) {
      const newNorm = convertToComparableUnit(newItem.value, newItem.unit);
      if (
        (oldItem.unit === newItem.unit || oldNorm.canonicalUnit === newNorm.canonicalUnit) &&
        (oldItem.value !== newItem.value || oldItem.unit !== newItem.unit)
      ) {
        deltas.push({
          beforeRaw: oldItem.raw,
          afterRaw: newItem.raw,
          beforeValue: oldItem.value,
          afterValue: newItem.value,
          unit: oldItem.unit === newItem.unit ? newItem.unit : `${oldItem.unit} -> ${newItem.unit}`,
          context: `${oldLine.trim()} => ${newLine.trim()}`.slice(0, 220),
        });
        break;
      }
    }
  }
  return deltas;
}

export function computeLineDiff(oldText: string, newText: string): ComputedDiff {
  const oldLines = oldText.replace(/\r\n/g, '\n').split('\n');
  const newLines = newText.replace(/\r\n/g, '\n').split('\n');

  const n = oldLines.length;
  const m = newLines.length;

  // LCS DP table (fast for documents up to ~2000 lines; line-level)
  const dp: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldNum = 1;
  let newNum = 1;
  let addedCount = 0;
  let removedCount = 0;
  let unchangedCount = 0;

  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      lines.push({
        type: 'unchanged',
        lineNumberOld: oldNum++,
        lineNumberNew: newNum++,
        text: oldLines[i],
      });
      unchangedCount++;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({
        type: 'removed',
        lineNumberOld: oldNum++,
        lineNumberNew: null,
        text: oldLines[i],
      });
      removedCount++;
      i++;
    } else {
      lines.push({
        type: 'added',
        lineNumberOld: null,
        lineNumberNew: newNum++,
        text: newLines[j],
      });
      addedCount++;
      j++;
    }
  }

  while (i < n) {
    lines.push({
      type: 'removed',
      lineNumberOld: oldNum++,
      lineNumberNew: null,
      text: oldLines[i++],
    });
    removedCount++;
  }

  while (j < m) {
    lines.push({
      type: 'added',
      lineNumberOld: null,
      lineNumberNew: newNum++,
      text: newLines[j++],
    });
    addedCount++;
  }

  // Group adjacent removed/added blocks into structured change events
  const numericDeltas: NumericDelta[] = [];
  const detectedChanges: ComputedDiff['detectedChanges'] = [];

  let activeSection = 'General';
  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx];
    const headingMatch = /^#{1,4}\s+(.+)$/.exec(line.text.trim()) || /^(\d+(?:\.\d+)*)\s+([A-Z].+)$/.exec(line.text.trim());
    if (headingMatch && line.type !== 'removed') {
      activeSection = line.text.replace(/^#+\s*/, '').trim().slice(0, 80);
    }

    if (line.type === 'unchanged') {
      idx++;
      continue;
    }

    const removedBlock: string[] = [];
    const addedBlock: string[] = [];

    while (idx < lines.length && lines[idx].type !== 'unchanged') {
      if (lines[idx].type === 'removed' && lines[idx].text.trim()) {
        removedBlock.push(lines[idx].text.trim());
      } else if (lines[idx].type === 'added' && lines[idx].text.trim()) {
        addedBlock.push(lines[idx].text.trim());
      }
      idx++;
    }

    if (removedBlock.length === 0 && addedBlock.length === 0) continue;

    // Pair lines inside the hunk when possible to detect exact numeric/requirement changes
    const maxPairs = Math.max(removedBlock.length, addedBlock.length);
    for (let k = 0; k < maxPairs; k++) {
      const oldLine = removedBlock[k] ?? '';
      const newLine = addedBlock[k] ?? '';
      if (!oldLine && !newLine) continue;

      if (oldLine && newLine) {
        const lineDeltas = detectNumericDeltas(oldLine, newLine);
        if (lineDeltas.length > 0) {
          numericDeltas.push(...lineDeltas);
          const first = lineDeltas[0];
          detectedChanges.push({
            changeCategory: 'numeric_change',
            severity: 'high',
            sectionTitle: activeSection,
            oldText: oldLine,
            newText: newLine,
            numericDelta: first,
            semanticSummary: `Numeric threshold modified from "${first.beforeRaw}" to "${first.afterRaw}" in ${activeSection}. Downstream capacity, timeout, or test thresholds may require revision.`,
          });
          continue;
        }

        const isReword = tokenJaccard(oldLine, newLine) > 0.72;
        const isConstraint = /\b(must|shall|required|limit|max|min|expire|timeout|ssl|tls|auth|encrypt)\b/i.test(
          `${oldLine} ${newLine}`
        );
        const isApi = /\b(GET|POST|PUT|PATCH|DELETE|\/api\/|endpoint|payload|status\s+\d{3})\b/i.test(
          `${oldLine} ${newLine}`
        );

        detectedChanges.push({
          changeCategory: isApi
            ? 'api_contract_change'
            : isReword
              ? 'reworded_passage'
              : isConstraint
                ? 'constraint_change'
                : 'modified_requirement',
          severity: isReword ? 'low' : isConstraint || isApi ? 'high' : 'medium',
          sectionTitle: activeSection,
          oldText: oldLine,
          newText: newLine,
          numericDelta: null,
          semanticSummary: isReword
            ? `Minor wording refinement detected in ${activeSection}; core constraint semantics appear preserved.`
            : `Substantive modification in ${activeSection} requiring dependency and evidence review.`,
        });
      } else if (!oldLine && newLine) {
        const isHeading = /^#{1,4}\s+/.test(newLine);
        detectedChanges.push({
          changeCategory: isHeading ? 'structural_change' : 'added_requirement',
          severity: isHeading ? 'low' : 'medium',
          sectionTitle: activeSection,
          oldText: '',
          newText: newLine,
          numericDelta: null,
          semanticSummary: isHeading
            ? `New section "${newLine.replace(/^#+\s*/, '')}" added.`
            : `New statement added in ${activeSection}: "${newLine.slice(0, 120)}".`,
        });
      } else if (oldLine && !newLine) {
        detectedChanges.push({
          changeCategory: 'removed_requirement',
          severity: 'medium',
          sectionTitle: activeSection,
          oldText: oldLine,
          newText: '',
          numericDelta: null,
          semanticSummary: `Statement removed from ${activeSection}: "${oldLine.slice(0, 120)}". Verify dependent implementations or tests.`,
        });
      }
    }
  }

  return {
    lines,
    addedCount,
    removedCount,
    unchangedCount,
    numericDeltas,
    detectedChanges,
  };
}

export function tokenJaccard(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\W+/).filter((t) => t.length > 2));
  const setB = new Set(b.toLowerCase().split(/\W+/).filter((t) => t.length > 2));
  if (setA.size === 0 && setB.size === 0) return 1;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}
