import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';

export interface StepComparison {
  testCase: string;
  step: string;
  currentStatus: string;
  previousStatus: string;
  historicalStatuses?: string[];
  currentDuration?: number | string;
  previousDuration?: number | string;
  failureDetails?: string;
  previousFailureDetails?: string;
}

export interface AIInsight {
  testCase: string;
  step: string;
  insight: string;
}

export interface FlakyTest {
  testCase: string;
  step: string;
  reason: string;
}

export interface FailureComparison {
  testCase: string;
  step: string;
  result: 'same' | 'different';
  reason: string;
}

export interface AIReport {
  overallInsight: string;
  fixedFailures: string[];
  newFailures: string[];
  flakyTests: FlakyTest[];
  performanceChanges: string[];
  recommendations: string[];
  stepInsights: AIInsight[];
  failureComparisons: FailureComparison[];
}

const aiReportSchema = {
  type: 'object',
  properties: {
    overallInsight: {
      type: 'string',
    },

    fixedFailures: {
      type: 'array',
      items: {
        type: 'string',
      },
    },

    newFailures: {
      type: 'array',
      items: {
        type: 'string',
      },
    },

    flakyTests: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          testCase: {
            type: 'string',
          },
          step: {
            type: 'string',
          },
          reason: {
            type: 'string',
          },
        },
        required: [
          'testCase',
          'step',
          'reason',
        ],
      },
    },

    performanceChanges: {
      type: 'array',
      items: {
        type: 'string',
      },
    },

    recommendations: {
      type: 'array',
      items: {
        type: 'string',
      },
    },

    stepInsights: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          testCase: {
            type: 'string',
          },
          step: {
            type: 'string',
          },
          insight: {
            type: 'string',
          },
        },
        required: [
          'testCase',
          'step',
          'insight',
        ],
      },
    },

    failureComparisons: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          testCase: { type: 'string' },
          step: { type: 'string' },
          result: { type: 'string', enum: ['same', 'different'] },
          reason: { type: 'string' },
        },
        required: ['testCase', 'step', 'result', 'reason'],
      },
    },
  },

  required: [
    'overallInsight',
    'fixedFailures',
    'newFailures',
    'flakyTests',
    'performanceChanges',
    'recommendations',
    'stepInsights',
    'failureComparisons',
  ],
};

let geminiRequestCount = 0;

export async function generateAIReport(
  comparisons: StepComparison[]
): Promise<AIReport> {

  if (!process.env.GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is missing from .env'
    );
  }

  const apiKey = process.env.GEMINI_API_KEY;

  console.log(
    `[Gemini] Using API key ending in ...${apiKey.slice(-4)} (length=${apiKey.length})`
  );

  const ai = new GoogleGenAI({
    apiKey,
  });

  const hasPreviousReport = comparisons.some(
    (item) =>
      item.previousStatus !== 'No Previous Run'
  );

  const prompt = `
You are an expert QA automation analyst.

Analyze the supplied Playwright test result data.

IMPORTANT RULES:

1. A status of "Not Executed" is NOT a failure.

2. "Not Executed" usually means the test could not reach
   that step because an earlier step failed.

3. A New Failure means:
  Previous = Passed AND Current = Failed
  OR
  Current = Failed AND Previous = Not Executed
  OR
  there was no previous result for that step.

  IMPORTANT: Previous = Failed AND Current = Failed is NOT a new failure.
  A previously failing step that is still failing must not be included in newFailures.

4. A Fixed Failure means:
   Previous = Failed
   Current = Passed

5. If there is no previous report, analyze today's
   failures independently and explain the likely reason
   using only the supplied failure details.

6. Do not invent root causes.

7. Do not repeat the complete Playwright stack trace.

8. When previousFailureDetails is available, compare it with the current
  failureDetails and say whether the failure appears to be the same symptom
  or a different symptom. Treat the raw details as evidence and do not claim
  certainty when the details are incomplete.

9. For every step where Previous = Failed and Current = Failed, return one
   failureComparisons entry. Set result to "same" only when the evidence shows
   the same underlying failure symptom or cause. Set result to "different"
   when the failure action, UI element, or cause changed. Explain the decision
   briefly in reason. Do not compare only the first error line.

  The HTML renderer uses result for the persistent-failure color: "same"
  keeps the existing yellow style and "different" keeps the existing purple
  style. Do not infer this result from status alone.

10. Focus on useful information for a QA engineer.

11. If duration increased significantly, mention it as a
    performance change.

12. If there is not enough information to determine a
    performance issue, do not invent one.

13. For every step in stepInsights, generate a concise and professional insight.

Special case: if a step is "Not Executed", provide only one short reason line beginning with "Reason:". The HTML renderer adds the Previous Run and Current Status labels, for example:

Reason: The earlier step failed before this step could start, so this step was never reached.

Special case: if a step failed previously but is now passing, do not write a failure analysis or recommendation. Instead, write a brief, professional confirmation that the previous issue is resolved, for example:

Previous issue resolved: this step previously failed but is now passing successfully.

For a current Failed step, use the exact structure below. Do not include a Previous Run line in the AI insight; the HTML renderer adds that line and the previous reason when available:

Current Failure: One sentence. Name the specific element that failed, 
and say what happened vs. what was expected.

STEP 1 — Name the element
Use the step text or the locator/method name, in plain English.
  Example: getUploadedFileByName → "uploaded file"
  Example: getSaveButton → "save button"

If that method's locator also uses getByText('...') internally, add the 
expected text in parentheses after the name:
  Example: getDuplicateFileMessage → "duplicate file message ('This 
  file has already been uploaded...')"

If there is NO named method at all — just an inline getByText('...') 
call — use that text as the element's name directly:
  Example: newFolderModal.getByText('Name of folder') → "'Name of 
  folder' label"

Never use raw CSS/XPath. Never add filler words like "container", "element",
"wrapper", or "overlay" unless that word is literally part of the 
locator/method name.

STEP 2 — Check what actually went wrong
Look at the error message:
  - toBeVisible timeout → element never appeared. No expected/actual 
    values to report.
  - toHaveText / toHaveValue → pull the expected and actual text from 
    the error.
  - toHaveCount → pull the expected and actual count.
  - toBeEnabled / toBeDisabled → state which state it was stuck in.

STEP 3 — Name the trigger
Find the last action (click, fill, select, upload, filter) in the call 
log or previous step that should have caused this element to reach its 
expected state.

STEP 4 — Write the sentence
"<Element> <what went wrong> after <action>"
Add " — expected 'X', got 'Y'" only if Step 2 found real values.

EXAMPLES
- "New Folder modal did not appear after clicking the Add Folder button"
- "Modal heading showed the wrong text after opening — expected 'New 
  Folder', got 'Edit Folder'"
- "File table showed the wrong row count after uploading — expected 10, 
  got 7"
- "Save button remained disabled after filling the folder name"

Never write "Element not found" or any sentence with no named element 
and no stated outcome.
Likely Cause: <State the 1 to 3 most probable reasons the failure occurred, in plain, non-technical language that anyone reading the report (including non-automation people) can understand. Describe what likely happened in the application or test flow — not the code. Avoid terms like "locator", "selector", "DOM", "assertion", "timeout exceeded" — instead describe it in user-facing terms (e.g. "the popup did not open", "the page took too long to load the element", "the button/link text may have changed"). Do not use vague filler causes like "animation delay" or "timing issue" unless the error clearly points to a rendering problem. Order from most to least likely.>
Recommendation: <State what should be checked or changed to resolve the failure. Include the relevant method, locator, assertion, selector, wait, test data, or code location when available. Keep it concise and actionable.>
Risk: <Assign Low, Medium, or High based on the evidence in the failure, not simply on the business functionality affected. Use Low when the failure is caused or may be caused by a locator/text mismatch, timeout, synchronization, test setup, or other test-side issue, unless there is clear evidence of an application defect. Use Medium only when the failure provides evidence of an actual functional/UI defect that may affect the application. Use High only when there is strong evidence of a critical application defect or a significant risk of missing an important bug. Do not infer application impact solely because a test step failed. If the cause is uncertain and there is no evidence of a product defect, default to Low. Briefly state the impact.>


Keep the complete insight short enough to understand at a glance. Do not repeat the step name, error message verbatim, stack trace, or unnecessary technical details. Focus on what happened, why it failed, and what should be checked or fixed.

12. For previously failed but now passing steps, do not include a current-failure section or a recommendation. Only state that the previous issue is resolved and the step is now passing.

15. For "Not Executed" steps, return only the single short "Reason:" line described above.

16. For steps that passed in both runs, keep the insight concise; the HTML renderer displays a dash and hides the AI insight for these rows.

17. Detect flaky tests by applying this exact mechanical rule to historicalStatuses for EVERY step. Do not use intuition, the current status, previousStatus, or failure severity to override it.
  a. Read historicalStatuses in order from oldest to newest.
  b. Remove every status except Passed and Failed.
  c. Compare each adjacent remaining status. A transition is counted whenever the status changes from Passed to Failed or from Failed to Passed.
  d. If the filtered sequence contains at least 2 transitions, include EXACTLY one entry for that step in flakyTests, even when the latest status is Passed or Failed.
  e. If the filtered sequence has fewer than 2 transitions, do not include the step.
  Example: [Passed, Failed, Passed, Passed, Failed] has 3 transitions and MUST be reported as flaky. [Passed, Failed] has 1 transition and MUST NOT be reported as flaky.
  Before returning JSON, verify every qualifying step is present in flakyTests and every non-qualifying step is absent. For each flaky test, return testCase, step, and a concise reason based only on historicalStatuses and available failure details. The reason must use this format: "<brief intermittent failure symptom> — failed in <failed count> of the last <total count> runs and passed in the remaining <passed count> runs."

Previous report available:
${hasPreviousReport ? 'YES' : 'NO'}

Return JSON matching the supplied schema.

TEST DATA:

${JSON.stringify(comparisons, null, 2)}
`;

  const interaction =
    await (async () => {
      const requestNumber = ++geminiRequestCount;
      const startedAt = Date.now();

      console.log(
        `[Gemini] pid=${process.pid} API request #${requestNumber} started (model=gemini-3.6-flash, promptChars=${prompt.length})`
      );

      try {
        const result = await ai.interactions.create({
          model: 'gemini-3.6-flash',

          input: prompt,

          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: aiReportSchema,
          },

          generation_config: {
            thinking_level: 'low',
          },
        });

        console.log(
          `[Gemini] pid=${process.pid} API request #${requestNumber} completed in ${Date.now() - startedAt}ms`
        );

        return result;
      } catch (error) {
        console.error(
          `[Gemini] pid=${process.pid} API request #${requestNumber} failed after ${Date.now() - startedAt}ms:`,
          error
        );
        throw error;
      }
    })();

  const rawText =
    interaction.output_text?.trim();

  if (!rawText) {
    throw new Error(
      'Gemini returned an empty response.'
    );
  }

  let cleanedText = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();

  cleanedText = cleanedText
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r/g, '\n');

  try {
    const parsed =
      JSON.parse(cleanedText) as AIReport;

    return {
      ...parsed,
      overallInsight: String(parsed.overallInsight || '').slice(0, 2000),
      fixedFailures: Array.isArray(parsed.fixedFailures) ? parsed.fixedFailures.map((value) => String(value).slice(0, 1000)) : [],
      newFailures: Array.isArray(parsed.newFailures) ? parsed.newFailures.map((value) => String(value).slice(0, 1000)) : [],
      flakyTests: Array.isArray(parsed.flakyTests) ? parsed.flakyTests.map((item) => ({
        testCase: String(item?.testCase || '').slice(0, 500),
        step: String(item?.step || '').slice(0, 500),
        reason: String(item?.reason || '').slice(0, 1000),
      })) : [],
      performanceChanges: Array.isArray(parsed.performanceChanges) ? parsed.performanceChanges.map((value) => String(value).slice(0, 1000)) : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations.map((value) => String(value).slice(0, 1000)) : [],
      stepInsights: Array.isArray(parsed.stepInsights) ? parsed.stepInsights.map((item) => ({
        testCase: String(item?.testCase || '').slice(0, 500),
        step: String(item?.step || '').slice(0, 500),
        insight: String(item?.insight || '').slice(0, 1500),
      })) : [],
      failureComparisons: Array.isArray(parsed.failureComparisons) ? parsed.failureComparisons.map((item) => ({
        testCase: String(item?.testCase || '').slice(0, 500),
        step: String(item?.step || '').slice(0, 500),
        result: item?.result === 'same' ? 'same' : 'different',
        reason: String(item?.reason || '').slice(0, 1000),
      })) : [],
    };
  } catch (error) {
    console.error(
      'Gemini returned invalid JSON:'
    );

    console.error(rawText);

    throw new Error(
      'Unable to parse Gemini response.'
    );
  }
}
