-- Separate database for the automated test suite so `npm test` never touches dev data.
CREATE DATABASE brushblush_test OWNER bb;
