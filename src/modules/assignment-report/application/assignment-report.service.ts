import { validateAssignmentReportPeriod } from '../domain/assignment-report-period.js';
import type { AssignmentReportRepository } from './assignment-report.ports.js';

export class AssignmentReportService {
  constructor(private readonly repository: AssignmentReportRepository) {}

  async summarize(fromValue: unknown, toValue: unknown) {
    const { from, to } = validateAssignmentReportPeriod(fromValue, toValue);
    const items = (await this.repository.countByContext(from, to)).map(
      ({ career, subject_id, academic_group_id, assignment_count }) => ({ career, subject_id, academic_group_id, assignment_count }),
    );
    const total = items.reduce((sum, item) => sum + item.assignment_count, 0);
    return { total, items };
  }
}
