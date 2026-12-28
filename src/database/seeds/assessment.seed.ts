import { GradingStrategy } from '@/common/constants.common';

export interface TestCaseSeed {
  title: string;
  input: string;
  output: string;
  hidden?: boolean;
  weight?: number;
}

export interface AssessmentSeed {
  gradingStrategy?: GradingStrategy;
  passingPercentage?: number;
  testCases: TestCaseSeed[];
}

/**
 * Output-match grading for the exercises Judge0 can run, keyed by
 * `<path>:<course>:<module>:<exercise>`. Browser-only exercises are left
 * ungraded: the browser provider never runs on the server.
 */
export const ASSESSMENTS: Record<string, AssessmentSeed> = {
  'frontend:1:0:0': {
    gradingStrategy: GradingStrategy.BINARY,
    testCases: [
      { title: 'Greets Ada', input: 'Ada', output: 'Hello, Ada!' },
      {
        title: 'Greets another name',
        input: 'Grace',
        output: 'Hello, Grace!',
        hidden: true,
      },
      {
        title: 'Keeps spaces inside the name',
        input: 'Ada Lovelace',
        output: 'Hello, Ada Lovelace!',
        hidden: true,
      },
    ],
  },
  'frontend:1:1:0': {
    passingPercentage: 100,
    testCases: [
      { title: 'n = 5', input: '5', output: '1\n2\nFizz\n4\nBuzz' },
      { title: 'n = 1', input: '1', output: '1', hidden: true },
      {
        title: 'n = 15',
        input: '15',
        output:
          '1\n2\nFizz\n4\nBuzz\nFizz\n7\n8\nFizz\nBuzz\n11\nFizz\n13\n14\nFizzBuzz',
        hidden: true,
        weight: 2,
      },
    ],
  },
  'python:0:0:0': {
    gradingStrategy: GradingStrategy.BINARY,
    testCases: [
      { title: 'Two positives', input: '2 3', output: '5' },
      { title: 'A negative', input: '-4 10', output: '6' },
      {
        title: 'Large numbers',
        input: '1000000 2500000',
        output: '3500000',
        hidden: true,
      },
      { title: 'Both negative', input: '-7 -8', output: '-15', hidden: true },
    ],
  },
  'python:0:1:0': {
    gradingStrategy: GradingStrategy.BINARY,
    testCases: [
      { title: 'Odd', input: '7', output: 'odd' },
      { title: 'Even', input: '10', output: 'even', hidden: true },
      { title: 'Zero', input: '0', output: 'even', hidden: true },
      { title: 'Negative odd', input: '-3', output: 'odd', hidden: true },
    ],
  },
  'python:1:0:0': {
    passingPercentage: 75,
    testCases: [
      {
        title: 'Repeated word',
        input: 'the cat and the hat',
        output: 'the 2\ncat 1\nand 1\nhat 1',
      },
      { title: 'One word', input: 'hello', output: 'hello 1', hidden: true },
      {
        title: 'All the same',
        input: 'go go go',
        output: 'go 3',
        hidden: true,
      },
      {
        title: 'Case matters',
        input: 'A a A',
        output: 'A 2\na 1',
        hidden: true,
      },
    ],
  },
  'backend:0:0:0': {
    testCases: [
      { title: 'Two lines', input: 'abc\nhello', output: 'cba\nolleh' },
      { title: 'One line', input: 'racecar', output: 'racecar', hidden: true },
      {
        title: 'Spaces',
        input: 'a b c\nno on',
        output: 'c b a\nno on',
        hidden: true,
      },
    ],
  },
  'algorithms:0:0:0': {
    passingPercentage: 80,
    testCases: [
      { title: 'Target repeated', input: '5 3\n1 3 3 3 9', output: '1' },
      {
        title: 'Target missing',
        input: '4 5\n1 2 3 4',
        output: '-1',
        hidden: true,
      },
      { title: 'Target first', input: '3 1\n1 1 2', output: '0', hidden: true },
      {
        title: 'Target last',
        input: '4 9\n1 2 3 9',
        output: '3',
        hidden: true,
      },
      { title: 'Single element', input: '1 7\n7', output: '0', hidden: true },
    ],
  },
};
