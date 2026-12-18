export interface SonarIssue {
  key: string;
  rule: string;
  component: string;
  file: string;
  line: number;
  message: string;
  effortMin: number;
  severity: string;
}
