/**
 * Tests draaien tegen een APARTE database (TEST_DATABASE_URL), nooit tegen je
 * echte data. Standaard: lokale database "outreach_test".
 */
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://outreach:outreach@localhost:5432/outreach_test";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-1234";
process.env.ADMIN_PASSWORD = "test-password";
