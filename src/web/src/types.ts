export type Finding = {
  key: string;
  label: string;
  status: "pass" | "issue" | "pending";
  category?: "automatic" | "manual" | "unavailable";
  can_fix?: boolean;
  severity: string;
  actual: string;
  expected: string;
  advice: string;
  source: string;
  source_url: string;
  locations: { id: string; location: string; text: string }[];
};
export type Fix = {
  key: string;
  anchor?: string;
  label: string;
  location: string;
  before: string;
  after: string;
  source: string;
};
export type Result = {
  rule_version: string;
  findings: Finding[];
  counts: Record<string, number>;
  category_counts?: Record<string, number>;
  parser_version?: string;
  fixes?: Fix[];
  corrected_sha256?: string;
  annotated_sha256?: string;
  annotation_count?: number;
  correction_skipped?: boolean;
  statistics?: { label: string; count: number; kind: string }[];
  comparison?: {
    previous_version: number;
    resolved: string[];
    new: string[];
    remaining: string[];
    unconfirmed: string[];
  };
};
export type Version = {
  id: string;
  paper_id: string;
  student_id: string;
  number: number;
  title: string;
  filename: string;
  name: string;
  student_no: string;
  material_type: string;
  paper_type: string;
  status: string;
  created_at: string;
  error?: string;
  identity: Identity;
  result: Result | null;
  summary?: {
    fixed: number;
    issues: number;
    pending: number;
    passed: number;
    rule_version: string;
    has_correction: boolean;
  } | null;
};
export type Identity = {
  values: { student_no: string; name: string; title: string; major: string };
  warnings: string[];
  suggested_material?: string;
};
export type Inspection = {
  upload_id: string;
  filename: string;
  identity: Identity;
  material_type: string | null;
  paper_type: string;
  version: Version | null;
};
export type Standard = {
  version: string;
  source_url: string;
  paper_types: Record<string, string>;
  material_types: Record<string, string>;
};
export type Student = {
  id: string;
  name: string;
  student_no: string;
  version_count: number;
};
