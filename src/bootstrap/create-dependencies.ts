import type { Pool } from 'pg';
import config from '../config.js';
import { PgUserRepository } from '../modules/auth/infrastructure/repositories/pg-user.repository.js';
import { PgResetTokenRepository } from '../modules/auth/infrastructure/repositories/pg-reset-token.repository.js';
import { PgPermissionMatrixRepository } from '../modules/auth/infrastructure/repositories/pg-permission-matrix.repository.js';
import { PgRoleGrantRepository } from '../modules/auth/infrastructure/repositories/pg-role-grant.repository.js';
import { BcryptHasher } from '../modules/auth/infrastructure/services/bcrypt-hasher.service.js';
import { JwtTokenService } from '../modules/auth/infrastructure/services/jwt-token.service.js';
import { ConsoleMailer } from '../modules/auth/infrastructure/services/console-mailer.service.js';
import { PgPatientRepository } from '../modules/patients/infrastructure/repositories/pg-patient.repository.js';
import { PgPatientPersonalDataAccessRepository } from '../modules/patients/infrastructure/repositories/pg-patient-personal-data-access.repository.js';
import { PgStudentRepository } from '../modules/students/infrastructure/repositories/pg-student.repository.js';
import { PgTeacherRepository } from '../modules/teachers/infrastructure/repositories/pg-teacher.repository.js';
import { DraftService, PgOralSurgeryDraftRepository } from '../modules/oral-surgery-drafts/index.js';
import { PgOralSurgerySubjectRepository } from '../modules/oral-surgery-subjects/index.js';
import { HygienePreventiveDraftService, PgHygienePreventiveDraftRepository } from '../modules/hygiene-preventive-drafts/index.js';
import { PgHygienePreventiveSubjectRepository } from '../modules/hygiene-preventive-subjects/index.js';
import { PgEndodonticsSubjectRepository } from '../modules/endodontics-subjects/index.js';
import { EndodonticsDraftService, PgEndodonticsDraftRepository } from '../modules/endodontics-drafts/index.js';
import { PgCareerRepository } from '../modules/careers/infrastructure/repositories/pg-career.repository.js';
import { PgSubjectRepository } from '../modules/subjects/infrastructure/repositories/pg-subject.repository.js';
import { PgGroupRepository } from '../modules/groups/infrastructure/repositories/pg-group.repository.js';
import { PgSubjectGroupRepository } from '../modules/subject-groups/infrastructure/repositories/pg-subject-group.repository.js';
import { PgTeacherHabilitationRepository } from '../modules/teacher-habilitations/infrastructure/repositories/pg-teacher-habilitation.repository.js';
import { PgStudentHabilitationRepository } from '../modules/student-habilitations/infrastructure/repositories/pg-student-habilitation.repository.js';
import { PgPatientAssignmentRepository } from '../modules/patient-assignments/index.js';
import { AssignmentReportService, PgAssignmentReportRepository } from '../modules/assignment-report/index.js';
import { PgPatientAvailabilityRepository } from '../modules/patient-availabilities/index.js';
import { PgPatientAssignmentOptionsRepository } from '../modules/patient-assignment-options/index.js';
import { PgUnitOfWork } from '../modules/shared/infrastructure/pg-unit-of-work.js';
import { PgKinesiologyEvaluationRepository } from '../modules/kinesiology-evaluations/index.js';
import { PgKinesiologyEvolutionRepository } from '../modules/kinesiology-evolutions/index.js';
import { PgReceptionAccessRepository } from '../modules/reception/infrastructure/repositories/pg-reception-access.repository.js';
import { PgReceptionPatientRepository } from '../modules/reception/infrastructure/repositories/pg-reception-patient.repository.js';
import { PgReceptionAvailabilityRepository } from '../modules/reception/infrastructure/repositories/pg-reception-availability.repository.js';

/** Build one app-local object graph; shared services are never global singletons. */
export function createDependencies(pool: Pool) {
  const repository = new PgUserRepository(pool);
  const resetTokenRepository = new PgResetTokenRepository(pool, config.resetTokenMaxOutstanding);
  const mailer = new ConsoleMailer();
  const patientRepository = new PgPatientRepository(pool);
  const studentRepository = new PgStudentRepository(pool);
  const teacherRepository = new PgTeacherRepository(pool);
  const careerRepository = new PgCareerRepository(pool);
  const oralSurgerySubjectRepository = new PgOralSurgerySubjectRepository(pool);
  const hygienePreventiveSubjectRepository = new PgHygienePreventiveSubjectRepository(pool);
  const endodonticsSubjectRepository = new PgEndodonticsSubjectRepository(pool);
  const subjectRepository = new PgSubjectRepository(pool);
  const groupRepository = new PgGroupRepository(pool);
  const subjectGroupRepository = new PgSubjectGroupRepository(pool);
  const teacherHabilitationRepository = new PgTeacherHabilitationRepository(pool);
  const unitOfWork = new PgUnitOfWork(pool);
  const patientPersonalDataAccessRepository = new PgPatientPersonalDataAccessRepository(unitOfWork, pool);
  const studentHabilitationRepository = new PgStudentHabilitationRepository(unitOfWork, pool);
  const patientAssignmentRepository = new PgPatientAssignmentRepository(unitOfWork, pool);
  const patientAvailabilityRepository = new PgPatientAvailabilityRepository(unitOfWork, pool);
  const patientAssignmentOptionsRepository = new PgPatientAssignmentOptionsRepository(pool);
  const kinesiologyEvaluationRepository = new PgKinesiologyEvaluationRepository(unitOfWork, pool);
  const kinesiologyEvolutionRepository = new PgKinesiologyEvolutionRepository(unitOfWork, pool);
  const oralSurgeryDraftRepository = new PgOralSurgeryDraftRepository(unitOfWork, pool);
  const oralSurgeryDraftService = new DraftService(oralSurgeryDraftRepository);
  const hygienePreventiveDraftRepository = new PgHygienePreventiveDraftRepository(unitOfWork, pool);
  const endodonticsDraftRepository = new PgEndodonticsDraftRepository(unitOfWork, pool);
  const endodonticsDraftService = new EndodonticsDraftService(endodonticsDraftRepository);
  const hasher = new BcryptHasher(config.bcryptCost);
  const tokenService = new JwtTokenService({
    secret: config.jwtSecret,
    secretKid: config.jwtSecretKid,
    previousSecrets: config.jwtPreviousSecrets,
    expiresIn: config.jwtExpiresIn,
  });
  const matrixReader = new PgPermissionMatrixRepository(pool);
  const roleGrantRepository = new PgRoleGrantRepository(pool);
  const receptionRepository = new PgReceptionAccessRepository(pool);
  const receptionPatientRepository = new PgReceptionPatientRepository(pool);
  const receptionAvailabilityRepository = new PgReceptionAvailabilityRepository(pool);

  return {
    auth: {
      repository, resetTokenRepository, mailer, hasher, tokenService, matrixReader, roleGrantRepository,
      clientUrl: config.clientUrl, resetTokenTtl: config.resetTokenTtl,
      receptionRepository, receptionPatientRepository, receptionAvailabilityRepository,
    },
    profiles: {
      patientRepository, patientPersonalDataAccessRepository, studentRepository, teacherRepository,
      userRepository: repository, hasher, unitOfWork, tokenService, matrixReader, roleGrantRepository,
    },
    academic: {
      careerRepository, oralSurgerySubjectRepository, hygienePreventiveSubjectRepository, endodonticsSubjectRepository, subjectRepository, groupRepository, subjectGroupRepository,
      studentHabilitationRepository, teacherHabilitationRepository,
      tokenService, matrixReader, roleGrantRepository,
    },
    clinical: {
      odontologyHistoryDb: pool,
      oralSurgeryDraftRepository, oralSurgeryDraftService,
      hygienePreventiveDraftService: new HygienePreventiveDraftService(hygienePreventiveDraftRepository),
      endodonticsDraftService,
      assignmentRepository: patientAssignmentRepository,
      assignmentReportService: new AssignmentReportService(new PgAssignmentReportRepository(pool)),
      availabilityRepository: patientAvailabilityRepository,
      assignmentOptionsRepository: patientAssignmentOptionsRepository,
      evaluationRepository: kinesiologyEvaluationRepository,
      evolutionRepository: kinesiologyEvolutionRepository,
      tokenService, matrixReader, roleGrantRepository,
    },
  };
}

export type AppDependencies = ReturnType<typeof createDependencies>;
