// Service enquiry validation (enquiryForm.js) - shared by the drawer and
// POST /api/enquiry, so these rules are what the server enforces.
// Run: npm test   (Node's built-in test runner - no extra dependencies)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ENQUIRY_SERVICES,
  toEnquiryPayload,
  validateEnquiry,
  describeEnquiryErrors,
  isValidPhone,
} from "./enquiryForm.js";

const VALID = {
  service: "Web Development",
  name: "Asha Rao",
  email: "asha@example.com",
  phone: "+91 98765 43210",
  message: "A new site for our studio.",
};

test("a complete enquiry is valid", () => {
  assert.deepEqual(validateEnquiry(toEnquiryPayload(VALID)), {});
});

test("payload keeps only known fields, trimmed", () => {
  const payload = toEnquiryPayload({ ...VALID, name: "  Asha  ", extra: "x", website: "bot" });
  assert.equal(payload.name, "Asha");
  assert.deepEqual(Object.keys(payload), ["service", "name", "email", "phone", "message"]);
});

test("non-string values become empty and are reported as required", () => {
  const errors = validateEnquiry(toEnquiryPayload({ service: 3, name: {}, email: [], phone: null, message: true }));
  assert.deepEqual(errors, {
    service: "required",
    name: "required",
    email: "required",
    phone: "required",
    message: "required",
  });
});

test("only listed services are accepted", () => {
  assert.equal(validateEnquiry({ ...VALID, service: "3D Modelling" }).service, "required");
  for (const service of ENQUIRY_SERVICES) {
    assert.equal(validateEnquiry({ ...VALID, service }).service, undefined, service);
  }
});

test("email must look like an address", () => {
  assert.equal(validateEnquiry({ ...VALID, email: "asha@" }).email, "invalid");
  assert.equal(validateEnquiry({ ...VALID, email: "asha example.com" }).email, "invalid");
});

test("phone numbers: local and international pass, junk fails", () => {
  for (const ok of ["9876543210", "+91 98765 43210", "(022) 2345-6789", "+44 20 7946 0958"]) {
    assert.ok(isValidPhone(ok), ok);
  }
  for (const bad of ["12345", "phone me", "+91 98765 4321O", "1234567890123456", "++919876543210"]) {
    assert.ok(!isValidPhone(bad), bad);
  }
});

test("over-long values are rejected", () => {
  assert.equal(validateEnquiry({ ...VALID, name: "a".repeat(121) }).name, "too long");
  assert.equal(validateEnquiry({ ...VALID, message: "a".repeat(1501) }).message, "too long");
});

test("error sentence lists fields in form order", () => {
  assert.equal(
    describeEnquiryErrors({ phone: "invalid", service: "required", email: "invalid" }),
    "Please add a service, a valid email and a valid mobile number."
  );
  assert.equal(describeEnquiryErrors({}), "");
});
