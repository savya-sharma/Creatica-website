import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_ENQUIRY, ENQUIRY_FIELDS, enquiryErrors, phoneInput, toEnquiry, toPayload, validate } from "./contactForm.js";
import { SERVICE_NAMES } from "../data/services.js";

const GOOD = { services: [SERVICE_NAMES[1]], name: " Asha Rao ", email: "asha@example.com", phone: "+91 98765-43210", message: "Hi" };
const errorsOf = (change) => Object.keys(enquiryErrors(toEnquiry({ ...GOOD, ...change })));

test("a complete enquiry passes, trimmed; services are optional", () => {
  assert.deepEqual(errorsOf({}), []);
  assert.deepEqual(errorsOf({ services: [] }), []);
  assert.equal(toEnquiry(GOOD).name, "Asha Rao");
});

test("every field is required", () => {
  assert.deepEqual(Object.keys(enquiryErrors(toEnquiry(EMPTY_ENQUIRY))), ENQUIRY_FIELDS);
  assert.deepEqual(errorsOf({ name: "   " }), ["name"]);
});

test("email and phone are checked", () => {
  for (const email of ["asha", "asha@", "a b@c.de", "asha@example"]) assert.deepEqual(errorsOf({ email }), ["email"], email);
  for (const phone of ["12345", "phone me", "98765 43210 x", "1234567890123456", "+"]) assert.deepEqual(errorsOf({ phone }), ["phone"], phone);
  for (const phone of ["9876543210", "(0141) 234-5678", "+1 415.555.0100"]) assert.deepEqual(errorsOf({ phone }), [], phone);
});

test("the phone field takes numbers only, and a leading +", () => {
  assert.equal(phoneInput("98a7b6"), "9876");
  assert.equal(phoneInput("+91 98765-43210"), "+919876543210");
  assert.equal(phoneInput("98+76"), "9876");
  assert.equal(phoneInput("abc"), "");
  assert.equal(phoneInput("+"), "+");
  assert.equal(phoneInput("12345678901234567"), "123456789012345");
});

test("only real services get through, once each", () => {
  const services = ["Something else", SERVICE_NAMES[2], SERVICE_NAMES[0], SERVICE_NAMES[2]];
  assert.deepEqual(toEnquiry({ services }).services, [SERVICE_NAMES[0], SERVICE_NAMES[2]]);
  assert.deepEqual(toEnquiry({ services: "Logo Design" }).services, []);
});

test("the contact page's own rules are as they were", () => {
  assert.deepEqual(Object.keys(validate(toPayload({}))), ["projectType", "budget", "name", "email", "message", "foundThrough"]);
});
