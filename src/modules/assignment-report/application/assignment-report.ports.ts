export type AssignmentCount = {
  career: string;
  subject_id: string;
  academic_group_id: string;
  assignment_count: number;
};

export interface AssignmentReportRepository {
  countByContext(from: string, to: string): Promise<readonly AssignmentCount[]>;
}
