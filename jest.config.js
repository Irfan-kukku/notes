module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/?(*.)+(spec|test).[jt]s?(x)'],
  clearMocks: true,
  restoreMocks: true,
  transform: {
    '^.+\\.[jt]sx?$': 'babel-jest',
  },
};
