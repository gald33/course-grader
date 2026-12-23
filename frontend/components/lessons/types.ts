/* Shared contract for guided lessons: the content schema (authored as JSON in
 * backend/app/lessons/content/, validated by backend/app/lessons/schema.py),
 * the student payload from /api/r/<token>/lessons/<slug>, and the backend
 * adapter the player talks to (student API or the instructor's no-save
 * preview). Keep in sync with the Pydantic models. */

/* ---------------- Content ---------------- */

/** Inline text. Supports **bold**, `code` (an LTR-isolated identifier,
 * formula or CSV name) and [[ltr text]] (LTR-isolated, not monospace).
 * Never HTML. */
export type Inline = string;

/** מבינים / מנסים / בודקים */
export type SectionLabel = 'understand' | 'try' | 'check';

export type TreeNode = {
  id: number;
  is_leaf: boolean;
  feature: string | null; // 'visits_30d' | 'days_since_purchase'
  threshold: number | null; // go left when value <= threshold
  left: number | null;
  right: number | null;
  prediction: 0 | 1;
  training_examples?: number;
  class_counts?: [number, number]; // [no, yes]
};

export type ManualCustomer = { id: string; label: Inline; visits_30d: number; days_since_purchase: number };

export type Block =
  | { type: 'text'; body: Inline[] }
  | { type: 'section'; label: SectionLabel; title?: Inline; blocks: Block[] }
  | { type: 'callout'; tone: 'info' | 'warn' | 'note'; title?: Inline; body: Inline[] }
  | { type: 'expander'; title: Inline; blocks: Block[] }
  | { type: 'list'; ordered?: boolean; items: Inline[] }
  | { type: 'table'; caption?: Inline; columns: { label: Inline; ltr?: boolean }[]; rows: Inline[][] }
  | { type: 'code'; caption?: Inline; code: string; highlight_lines?: number[] }
  | { type: 'download'; asset: string; label: Inline; description?: Inline }
  | { type: 'prompt'; title: Inline; text: string; note?: Inline }
  | { type: 'colab'; notebook_asset: string; section?: Inline; lead?: Inline | null; instructions: Inline[]; return_note: Inline }
  | { type: 'link'; target: 'peer_review' | 'lesson_list'; label: Inline; description?: Inline }
  | {
      type: 'manual_tree';
      caption?: Inline;
      feature_labels: Record<string, Inline>;
      root: number;
      nodes: TreeNode[];
      customers: ManualCustomer[];
    }
  | {
      type: 'split_illustration';
      caption?: Inline;
      feature_label: Inline;
      points: { value: number; label: 0 | 1 }[];
      candidate_thresholds: number[];
    }
  | {
      type: 'actual_tree';
      asset: string; // the exported model JSON (decision-tree-actual.json)
      caption?: Inline;
      examples: { visits_30d: number; days_since_purchase: number }[];
    }
  | { type: 'question'; question: string }
  | {
      type: 'experiment_log';
      min_complete: number;
      suggested_runs: { depth_kind: DepthKind; depth: number | null; training_examples: number; note: Inline }[];
    }
  | { type: 'commitment' }
  | { type: 'summary' }
  | { type: 'ack'; key: string; label: Inline; description?: Inline }
  /* Interactive teaching widgets (schema.py has the rules). */
  | { type: 'live_tokenizer'; encoding: 'o200k_base'; caption?: Inline; examples: string[]; initial?: string }
  | { type: 'next_word_guess'; asset: string; prompts: string[]; caption?: Inline; temperature?: boolean }
  | { type: 'attention_view'; caption?: Inline; sentences: AttentionSentence[] }
  | {
      type: 'neuron_playground';
      caption?: Inline;
      inputs: NeuronInput[];
      weight_range: [number, number];
      bias: number;
      bias_range: [number, number];
      activation: 'step' | 'sigmoid';
      output_labels: [Inline, Inline];
    }
  | {
      type: 'training_demo';
      caption?: Inline;
      x_label: Inline;
      y_label: Inline;
      class_labels: [Inline, Inline];
      points: { x: number; y: number; label: 0 | 1 }[];
      start: [number, number, number]; // w_x, w_y, bias
      learning_rate: number;
    }
  | { type: 'embedding_map'; asset: string; caption?: Inline; start?: string }
  | { type: 'image'; asset: string; alt: string; caption?: Inline }
  | { type: 'where_map'; caption?: Inline; rows: WhereRow[]; items: WhereItem[] }
  | { type: 'storage_lab'; caption?: Inline; records: Inline[] }
  | { type: 'json_explorer'; caption?: Inline; json_text: string }
  | { type: 'architecture_map'; caption?: Inline; parts: ArchitecturePart[]; items: ArchitectureItem[] }
  | { type: 'agent_turn_stepper'; caption?: Inline; frames: TurnFrame[]; done_ack?: string; done_label?: Inline }
  | { type: 'security_lab'; caption?: Inline; scenarios: LabScenario[]; done_ack?: string; done_label?: Inline };

/** One step of an illustrated agent turn. Frames after the first open with a
 * prediction (question, 2-3 options, reveal): not keyed, recorded or graded. */
export type TurnFrame = {
  id: string;
  title: Inline;
  question?: Inline;
  options?: { id: string; text: Inline }[];
  reveal?: Inline;
  context: Inline[];
  model_output_kind: 'text' | 'tool_request';
  model_output: Inline;
  harness: Inline;
  tool_result: Inline | null;
};

export interface WhereRow {
  title: Inline;
  places: { id: string; label: Inline; location: Inline; holds: Inline; lasts: Inline }[];
  links: Inline[];
  one_way?: boolean;
}

export interface WhereItem {
  id: string;
  label: Inline;
  places: string[];
  note: Inline;
}

export type ArchitecturePart = { id: string; label: Inline };
/** model_part: the lesson's own mapping, shown only when asked (a self-check, never graded). */
export type ArchitectureItem = { id: string; label: Inline; model_part: string; reason: Inline };

export type AttentionSentence = {
  id: string;
  label?: Inline;
  tokens: string[];
  weights: number[][]; // row i: how much token i draws on each token (hand-picked)
  start?: number;
};

export type NeuronInput = { key: string; label: Inline; min: number; max: number; step: number; value: number; weight: number };

/** next-word.json: precomputed offline from a small open model. */
export type NextWordData = {
  format: 1;
  model: string;
  revision: string;
  generated_at: string;
  script: string;
  prompts: {
    id: string;
    context: string;
    lang: 'he' | 'en';
    candidates: { word: string; share: number }[];
    top_tokens: { token: string; p: number }[];
    other_p: number;
  }[];
};

/** embedding-map.json: a 2D projection and full-dimension neighbours. */
export type EmbeddingMapData = {
  format: 1;
  model: string;
  revision: string;
  dimensions: number;
  projection: string;
  explained_variance_2d: number;
  generated_at: string;
  script: string;
  words: { id: string; text: string; group: string; lang: 'he' | 'en'; x: number; y: number; neighbors: { id: string; cosine: number }[] }[];
};

export type CompletionRule =
  | { type: 'answered'; question: string }
  | { type: 'ack'; key: string }
  | { type: 'experiments'; min_complete: number }
  | { type: 'commitment' };

export type LessonStep = {
  key: string;
  letter: string; // A..G, or a short marker for the optional extension
  title: Inline;
  goal?: Inline; // the guiding question of the step
  optional?: boolean; // optional steps never count toward required progress
  blocks: Block[];
  completion: CompletionRule[];
  next_hint?: Inline;
};

export type ChoiceOption = { id: string; text: Inline };

type QuestionBase = {
  key: string;
  step: string; // the step key the question belongs to
  mode: 'practice' | 'check'; // practice: unlimited tries, feedback at once; check: individual first answer before feedback
  prompt: Inline;
  context?: Inline;
};

export type SingleChoiceQuestion = QuestionBase & {
  type: 'single_choice';
  options: ChoiceOption[];
  explain?: 'none' | 'optional' | 'required'; // a short written reason alongside the choice
  explain_prompt?: Inline;
};

export type FreeTextQuestion = QuestionBase & {
  type: 'free_text';
  min_chars?: number;
  placeholder?: Inline;
};

export type Question = SingleChoiceQuestion | FreeTextQuestion;

/** Answer keys: private. Kept in the database (never in this repository's
 * fixtures), merged in on the server, never in anything a student receives. */
export type ChoiceAnswerKey = {
  correct: string[];
  feedback: Record<string, Inline>; // per option; an option left out gets no specific message
  misconceptions: Record<string, string>; // per wrong option: short instructor-facing tag
  explanation?: Inline;
};
export type FreeTextAnswerKey = { sample_reasoning: Inline[]; rubric: Inline[] };

export type Asset = { path: string; filename: string; mime: string; label: Inline; sha256: string };

export type LessonContent = {
  schema_version: 1;
  slug: string;
  title: string;
  guiding_question: Inline;
  course_code: string;
  date?: string;
  intro?: Inline;
  enrichment?: boolean; // deprecated, ignored (schema.py)
  assets: Record<string, Asset>;
  steps: LessonStep[];
  questions: Record<string, Question>;
};

/* ---------------- Student state (server payload) ---------------- */

export type Answer = { choice?: string; text?: string };

export type Feedback = {
  correct: boolean | null; // null for free text: recorded, not graded
  message?: Inline; // specific to the chosen option
  explanation?: Inline; // when correct, revealed, or after a check answer
  correct_options?: string[]; // only when correct, revealed, or after a check answer
  sample_reasoning?: Inline[]; // free text, after submission
  rubric?: Inline[];
};

export type QuestionState = {
  attempts: number; // submitted answers (reveals not counted)
  revealed: boolean;
  first: { answer: Answer; correct: boolean | null; submitted_at: string } | null;
  latest: { answer: Answer; correct: boolean | null; submitted_at: string; attempt_number: number } | null;
  feedback: Feedback | null;
};

export type StepStatus = { viewed: boolean; completed: boolean; done: number; total: number };

export type Progress = {
  revision: number;
  current_step_key: string | null;
  viewed: string[];
  acks: string[];
  drafts: Record<string, string>;
  started_at: string | null;
  updated_at: string | null;
  completed_at: string | null;
};

export type DepthKind = 'limited' | 'unlimited';

export type Experiment = {
  run_uuid: string;
  revision: number;
  depth_kind: DepthKind | null;
  depth: number | null; // only when depth_kind === 'limited'
  training_examples: number | null;
  // Fractions 0..1 in the API; the UI shows and accepts percentages 0..100.
  train_accuracy: number | null;
  validation_accuracy: number | null;
  baseline_validation: number | null;
  hypothesis: string;
  observation: string;
  explanation: string;
  provenance: 'student_entered';
  complete: boolean; // settings + all three results + observation present
  created_at: string;
  updated_at: string;
};

export type Commitment = {
  id: number;
  run_uuid: string | null;
  depth_kind: DepthKind;
  depth: number | null;
  training_examples: number;
  justification: string;
  committed_at: string;
  after_final_seen: boolean; // made after a final-test result had already been recorded
  final: {
    accuracy: number;
    precision: number | null;
    recall: number | null;
    note: string;
    recorded_at: string;
  } | null;
};

export type LessonPayload = {
  mode: 'student' | 'preview';
  lesson: { id: number; slug: string; title: string; status: 'draft' | 'published' | 'archived' };
  version: { id: number; number: number; content_hash: string; published_at: string | null };
  content: LessonContent; // answer keys stripped
  colab_url: string | null;
  asset_base: string; // e.g. "/lessons/lesson-2/v1" (asset paths are relative to the site root already)
  student: { name: string } | null;
  course: { name: string; code: string };
  progress: Progress | null; // null until the first save
  steps: Record<string, StepStatus>;
  questions: Record<string, QuestionState>;
  experiments: Experiment[];
  commitments: Commitment[];
  /** Instructor preview only: questions without a loaded answer key (they can't be checked). */
  missing_answer_keys?: string[];
};

/* ---------------- Requests ---------------- */

export type ProgressPatch = {
  expected_revision: number; // 0 before the first save
  current_step_key?: string;
  viewed_add?: string[];
  acks_add?: string[];
  acks_remove?: string[];
  /** null deletes the draft. Keys the player uses: `q:<question key>` (typed
   * answer text), `experiment_form`, `commitment_form`, `final_form` (JSON
   * strings of unsent forms). Any key up to 100 chars is accepted (at most 200
   * keys, 20,000 chars each, 200 KB in all); drafts are never attempts. */
  drafts?: Record<string, string | null>;
};

export type ExperimentInput = {
  expected_revision: number | null; // null to create
  depth_kind: DepthKind | null;
  depth: number | null;
  training_examples: number | null;
  train_accuracy_pct: number | null; // 0..100
  validation_accuracy_pct: number | null;
  baseline_validation_pct: number | null;
  hypothesis: string;
  observation: string;
  explanation: string;
};

export type CommitmentInput = {
  request_id: string;
  run_uuid: string | null;
  depth_kind: DepthKind;
  depth: number | null;
  training_examples: number;
  justification: string;
};

export type FinalInput = {
  final_accuracy_pct: number;
  final_precision_pct: number | null;
  final_recall_pct: number | null;
  final_note: string;
};

export type AttemptInput = { request_id: string; question_key: string; answer: Answer };

/* ---------------- Responses ---------------- */

export type ProgressResult = { progress: Progress; steps: Record<string, StepStatus> };
export type AttemptResult = {
  question_key: string;
  question: QuestionState;
  steps: Record<string, StepStatus>;
  completed_at: string | null;
};
export type ExperimentsResult = {
  experiments: Experiment[];
  steps: Record<string, StepStatus>;
  completed_at: string | null;
};
export type CommitmentsResult = {
  commitments: Commitment[];
  steps: Record<string, StepStatus>;
  completed_at: string | null;
};

/** Errors carry the API's detail.code: 'stale' (with `current`), 'invalid_values'
 * (with `fields`), 'not_signed_in', 'wrong_account', 'withdrawn', 'network', ... */
export class LessonApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public detail: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

/** What the player talks to. The student adapter calls the API; the
 * instructor preview keeps everything in memory and saves nothing. */
export interface LessonBackend {
  mode: 'student' | 'preview';
  load(): Promise<LessonPayload>;
  patchProgress(body: ProgressPatch): Promise<ProgressResult>;
  submitAttempt(body: AttemptInput): Promise<AttemptResult>;
  reveal(questionKey: string, requestId: string): Promise<AttemptResult>;
  saveExperiment(runUuid: string, body: ExperimentInput): Promise<ExperimentsResult>;
  deleteExperiment(runUuid: string, expectedRevision: number): Promise<ExperimentsResult>;
  commit(body: CommitmentInput): Promise<CommitmentsResult>;
  recordFinal(commitmentId: number, body: FinalInput): Promise<CommitmentsResult>;
}

/** One attack in the security lab (lesson 10): authored outcomes with the
 * defense off (a breach) and on (blocked). A simulation, not keyed or graded. */
export type LabOutcome = {
  verdict: 'breach' | 'blocked';
  lines: Inline[];
  meters?: { label: Inline; value: string }[] | null;
};
export type LabScenario = {
  id: string;
  title: Inline;
  setup: Inline;
  attack: Inline;
  defense: Inline;
  undefended: LabOutcome;
  defended: LabOutcome;
  why: Inline;
};
