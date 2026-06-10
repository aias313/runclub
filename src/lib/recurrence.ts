import { RRule } from "rrule";

/**
 * Compute the next occurrence of a recurring task after `from`.
 * Uses the task's current due date as dtstart so intervals like
 * "every 3 months" anchor to the schedule, not to completion time.
 * Returns null if the rule has no future occurrence or fails to parse.
 */
export function nextOccurrence(
  rruleString: string,
  currentDue: Date | null,
  from: Date = new Date()
): Date | null {
  try {
    const rule = RRule.fromString(rruleString);
    const options = { ...rule.origOptions };
    if (!options.dtstart) {
      options.dtstart = currentDue ?? from;
    }
    const anchored = new RRule(options);
    // Strictly after `from`, so completing on the due date rolls to the next slot.
    return anchored.after(from, false);
  } catch {
    return null;
  }
}
