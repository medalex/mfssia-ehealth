import { BadRequestException, PipeTransform } from '@nestjs/common';

// A patient has one identifier everywhere, the DID did:mfssia:patient:<uuid> (uuid in lower case): in the
// databases of the sources, in every MFSSIA request, in the consents (rx:patient) and the records (rx:hasPatient)
// of the DKG, and in the ZKP, whose record leaves bind stringToField(DID).
export const PATIENT_DID_PREFIX = 'did:mfssia:patient:';
export const PATIENT_DID_PATTERN =
  /^did:mfssia:patient:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isPatientDid(value: string): boolean {
  return PATIENT_DID_PATTERN.test(value);
}

// The DID itself; 400 for anything that is not a patient DID.
export function requirePatientDid(patientDid: string): string {
  if (!isPatientDid(patientDid)) throw invalidPatient(patientDid);
  return patientDid;
}

// Route parameter: the patient as a DID, refused with 400 otherwise.
export class PatientDidPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!isPatientDid(value ?? '')) throw invalidPatient(value);
    return value;
  }
}

function invalidPatient(value: string): BadRequestException {
  return new BadRequestException({
    error: 'invalid_patient',
    reason: `patient must be a DID ${PATIENT_DID_PREFIX}<patient id>, got '${value}'`,
  });
}
