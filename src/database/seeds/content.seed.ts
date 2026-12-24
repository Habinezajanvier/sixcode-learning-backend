import {
  Difficulty,
  ExerciseType,
  ExerciseVisibility,
  PublicationStatus,
} from '@/common/constants.common';
import type { ExerciseSample } from '@/database/models/exercises.models';

export type ProfileKey = 'js-browser' | 'js-node' | 'python';

export interface LessonSeed {
  title: string;
  minutes: number;
  content: string;
}

export interface ExerciseSeed {
  title: string;
  difficulty: Difficulty;
  type?: ExerciseType;
  description: string;
  instructions: string;
  inputDescription?: string;
  outputDescription?: string;
  samples?: ExerciseSample[];
  maxScore?: number;
  timeLimit?: number;
  memoryLimit?: number;
  /** First profile is the default language. */
  languages: { profile: ProfileKey; starter: string }[];
  /** Read-only files shared by every language. */
  sharedFiles?: { path: string; content: string }[];
  /** Index of the lesson in the same module this exercise practises. */
  lesson?: number;
  status?: PublicationStatus;
  visibility?: ExerciseVisibility;
}

export interface ModuleSeed {
  title: string;
  description: string;
  lessons: LessonSeed[];
  exercises?: ExerciseSeed[];
}

export interface CourseSeed {
  title: string;
  description: string;
  status?: PublicationStatus;
  modules: ModuleSeed[];
}

export interface PathSeed {
  key: string;
  title: string;
  description: string;
  difficulty: Difficulty;
  status?: PublicationStatus;
  courses: CourseSeed[];
}

/** Markdown written indented in this file, with the indent removed. */
const md = (strings: TemplateStringsArray, ...values: unknown[]) =>
  strings
    .reduce(
      (text, part, i) =>
        text + part + (i < values.length ? String(values[i]) : ''),
      '',
    )
    .replace(/^\n/, '')
    .trimEnd()
    .split('\n')
    .map((line, _, lines) => line.slice(indent(lines)))
    .join('\n')
    .concat('\n');

/** The indent every non-blank line shares; Prettier decides how deep it is. */
const indent = (lines: string[]) =>
  Math.min(
    ...lines
      .filter((line) => line.trim())
      .map((line) => line.length - line.trimStart().length),
  );

const B = Difficulty.BEGINNER;
const I = Difficulty.INTERMEDIATE;
const A = Difficulty.ADVANCED;

export const PATHS: PathSeed[] = [
  {
    key: 'frontend',
    title: 'Frontend Foundations',
    description:
      'Build real web pages from scratch: structure them with HTML, style them with CSS and bring them to life with JavaScript.',
    difficulty: B,
    courses: [
      {
        title: 'HTML & CSS Basics',
        description: 'The building blocks of every web page.',
        modules: [
          {
            title: 'Your first web page',
            description: 'Elements, tags and how a browser reads HTML.',
            lessons: [
              {
                title: 'What is HTML?',
                minutes: 5,
                content: md`
                  # What is HTML?

                  HTML (HyperText Markup Language) describes the **structure** of a page. A browser reads it top to bottom and builds a tree of elements.

                  ~~~html
                  <!DOCTYPE html>
                  <html lang="en">
                    <head>
                      <title>My first page</title>
                    </head>
                    <body>
                      <h1>Hello, web!</h1>
                      <p>This is a paragraph.</p>
                    </body>
                  </html>
                  ~~~

                  - \`<head>\` holds information _about_ the page.
                  - \`<body>\` holds what the visitor sees.
                `,
              },
              {
                title: 'Headings, paragraphs and links',
                minutes: 8,
                content: md`
                  # Headings, paragraphs and links

                  Use headings \`<h1>\` to \`<h6>\` in order, like the outline of a document.

                  ~~~html
                  <h1>Recipes</h1>
                  <h2>Breakfast</h2>
                  <p>Start the day with <a href="/pancakes">pancakes</a>.</p>
                  ~~~

                  > A page should have exactly one \`<h1>\`.
                `,
              },
              {
                title: 'Lists and images',
                minutes: 7,
                content: md`
                  # Lists and images

                  ~~~html
                  <ul>
                    <li>Flour</li>
                    <li>Eggs</li>
                  </ul>
                  <img
                    src="pancakes.jpg"
                    alt="A stack of pancakes with syrup"
                  />
                  ~~~

                  Always describe an image in \`alt\` — screen readers read it aloud.
                `,
              },
            ],
          },
          {
            title: 'Styling with CSS',
            description: 'Selectors, colours, spacing and the box model.',
            lessons: [
              {
                title: 'Selectors and properties',
                minutes: 10,
                content: md`
                  # Selectors and properties

                  ~~~css
                  h1 {
                    color: teal;
                    font-size: 2rem;
                  }
                  .note {
                    background: #fffbe6;
                  }
                  ~~~

                  A **selector** picks elements; each **declaration** sets one property.
                `,
              },
              {
                title: 'The box model',
                minutes: 12,
                content: md`
                  # The box model

                  Every element is a box: **content**, then **padding**, **border** and **margin**.

                  ~~~css
                  .card {
                    padding: 16px;
                    border: 1px solid #ddd;
                    margin-bottom: 24px;
                  }
                  ~~~
                `,
              },
            ],
          },
        ],
      },
      {
        title: 'JavaScript Essentials',
        description:
          'Variables, functions and logic — the language of the web.',
        modules: [
          {
            title: 'Values and variables',
            description: 'Store and change data.',
            lessons: [
              {
                title: 'let, const and types',
                minutes: 10,
                content: md`
                  # let, const and types

                  ~~~js
                  const name = 'Ada'; // cannot be reassigned
                  let score = 0; // can change
                  score = score + 10;

                  console.log(typeof name); // "string"
                  console.log(typeof score); // "number"
                  ~~~

                  Prefer \`const\`; reach for \`let\` only when the value must change.
                `,
              },
              {
                title: 'Strings and template literals',
                minutes: 8,
                content: md`
                  # Strings and template literals

                  ~~~js
                  const user = 'Grace';
                  console.log(\`Hello, \${user}!\`); // Hello, Grace!
                  ~~~
                `,
              },
            ],
            exercises: [
              {
                title: 'Say hello',
                difficulty: B,
                lesson: 1,
                description: 'Print a greeting with a template literal.',
                instructions: md`
                  Read a name from the first line of input and print \`Hello, <name>!\`.
                `,
                inputDescription: 'One line containing a name.',
                outputDescription: 'The greeting on one line.',
                samples: [{ input: 'Ada', output: 'Hello, Ada!' }],
                maxScore: 10,
                languages: [
                  {
                    profile: 'js-browser',
                    starter: md`
                      function greet(name) {
                      // Return the greeting
                      }

                      console.log(greet("Ada"));
                    `,
                  },
                  {
                    profile: 'js-node',
                    starter: md`
                      const name = require("fs").readFileSync(0, "utf8").trim();
                      // Print the greeting
                    `,
                  },
                ],
              },
            ],
          },
          {
            title: 'Functions and logic',
            description: 'Reusable code and decisions.',
            lessons: [
              {
                title: 'Writing functions',
                minutes: 12,
                content: md`
                  # Writing functions

                  ~~~js
                  function add(a, b) {
                    return a + b;
                  }

                  const double = (n) => n * 2;
                  ~~~
                `,
              },
              {
                title: 'if, else and comparisons',
                minutes: 10,
                content: md`
                  # if, else and comparisons

                  ~~~js
                  if (score >= 50) {
                    console.log('Pass');
                  } else {
                    console.log('Try again');
                  }
                  ~~~

                  Use \`===\` — it compares without converting types.
                `,
              },
            ],
            exercises: [
              {
                title: 'FizzBuzz',
                difficulty: B,
                lesson: 1,
                description: 'The classic warm-up.',
                instructions: md`
                  Print the numbers from 1 to \`n\`, one per line. For multiples of 3 print \`Fizz\`, for multiples of 5 print \`Buzz\`, and for multiples of both print \`FizzBuzz\`.
                `,
                inputDescription: 'A single integer n (1 ≤ n ≤ 100).',
                outputDescription: 'n lines.',
                samples: [{ input: '5', output: '1\n2\nFizz\n4\nBuzz' }],
                maxScore: 20,
                timeLimit: 1000,
                languages: [
                  {
                    profile: 'js-browser',
                    starter: md`
                      function fizzBuzz(n) {
                      // Print each line with console.log
                      }

                      fizzBuzz(15);
                    `,
                  },
                  {
                    profile: 'js-node',
                    starter: md`
                      const n = Number(require("fs").readFileSync(0, "utf8"));
                    `,
                  },
                ],
              },
              {
                title: 'Fix the discount calculator',
                difficulty: I,
                type: ExerciseType.DEBUGGING,
                lesson: 0,
                description:
                  'A function returns the wrong price. Find the bug.',
                instructions: md`
                  \`applyDiscount(price, percent)\` should return the price after a percentage discount, rounded to two decimals. It currently returns the wrong value — fix it.
                `,
                samples: [{ input: '200 15', output: '170.00' }],
                maxScore: 30,
                languages: [
                  {
                    profile: 'js-browser',
                    starter: md`
                      function applyDiscount(price, percent) {
                      return (price - percent).toFixed(2);
                      }

                      console.log(applyDiscount(200, 15));
                    `,
                  },
                ],
              },
              {
                title: 'Contest warm-up (contest only)',
                difficulty: I,
                description:
                  'Used in contests; learners must never see it in a course.',
                instructions: 'Hidden from the catalog.',
                visibility: ExerciseVisibility.CONTEST_ONLY,
                languages: [{ profile: 'js-node', starter: '' }],
              },
              {
                title: 'Unfinished exercise (draft)',
                difficulty: B,
                description: 'Still being written; learners must never see it.',
                instructions: 'Draft.',
                status: PublicationStatus.DRAFT,
                languages: [{ profile: 'js-browser', starter: '' }],
              },
            ],
          },
          {
            title: 'Working with arrays',
            description: 'Lists of values and how to transform them.',
            lessons: [
              {
                title: 'Arrays and loops',
                minutes: 12,
                content: md`
                  # Arrays and loops

                  ~~~js
                  const fruits = ['apple', 'banana', 'cherry'];
                  for (const fruit of fruits) {
                    console.log(fruit);
                  }
                  ~~~
                `,
              },
              {
                title: 'map, filter and reduce',
                minutes: 15,
                content: md`
                  # map, filter and reduce

                  ~~~js
                  const prices = [4, 10, 25];
                  const withTax = prices.map((p) => p * 1.18);
                  const cheap = prices.filter((p) => p < 15);
                  const total = prices.reduce((sum, p) => sum + p, 0);
                  ~~~
                `,
              },
            ],
            exercises: [
              {
                title: 'Shopping cart total',
                difficulty: I,
                type: ExerciseType.PROJECT,
                lesson: 1,
                description: 'A small multi-file project: total a cart.',
                instructions: md`
                  Implement \`cartTotal(items)\` in \`cart.js\`. Each item has a \`price\` and a \`quantity\`. Return the total, rounded to two decimals. \`index.js\` already prints the result for the sample cart.
                `,
                maxScore: 50,
                languages: [
                  {
                    profile: 'js-browser',
                    starter: md`
                      import { cartTotal } from "./cart.js";

                      const cart = [
                      { name: "Notebook", price: 3.5, quantity: 2 },
                      { name: "Pen", price: 1.25, quantity: 4 },
                      ];

                      console.log(cartTotal(cart));
                    `,
                  },
                ],
                sharedFiles: [
                  {
                    path: 'README.md',
                    content:
                      '# Shopping cart\n\nWrite `cartTotal` in `cart.js`. Expected output for the sample cart: `12.00`.\n',
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'React Fundamentals',
        description: 'Still being written — must stay hidden from learners.',
        status: PublicationStatus.DRAFT,
        modules: [
          {
            title: 'Components',
            description: 'Draft module.',
            lessons: [{ title: 'Draft lesson', minutes: 5, content: 'Draft.' }],
          },
        ],
      },
    ],
  },
  {
    key: 'python',
    title: 'Python Programming',
    description:
      'Learn to think like a programmer with Python — from your first print statement to working with real data.',
    difficulty: B,
    courses: [
      {
        title: 'Python Basics',
        description: 'Syntax, variables and control flow.',
        modules: [
          {
            title: 'Getting started',
            description: 'Run your first program.',
            lessons: [
              {
                title: 'Hello, Python',
                minutes: 5,
                content: md`
                  # Hello, Python

                  ~~~python
                  print("Hello, world!")
                  name = input()
                  print(f"Hi, {name}")
                  ~~~
                `,
              },
              {
                title: 'Numbers and arithmetic',
                minutes: 8,
                content: md`
                  # Numbers and arithmetic

                  ~~~python
                  print(7 / 2)   # 3.5
                  print(7 // 2)  # 3
                  print(7 % 2)   # 1
                  print(2 ** 10) # 1024
                  ~~~
                `,
              },
            ],
            exercises: [
              {
                title: 'Sum of two numbers',
                difficulty: B,
                lesson: 1,
                description: 'Read two integers and print their sum.',
                instructions:
                  'Read `a` and `b` from one line and print `a + b`.',
                inputDescription: 'Two integers separated by a space.',
                outputDescription: 'Their sum.',
                samples: [
                  { input: '2 3', output: '5' },
                  { input: '-4 10', output: '6', explanation: '-4 + 10 = 6' },
                ],
                maxScore: 10,
                timeLimit: 1000,
                memoryLimit: 64,
                languages: [
                  {
                    profile: 'python',
                    starter: 'a, b = map(int, input().split())\n',
                  },
                ],
              },
            ],
          },
          {
            title: 'Control flow',
            description: 'Decisions and loops.',
            lessons: [
              {
                title: 'Conditions',
                minutes: 10,
                content: md`
                  # Conditions

                  ~~~python
                  age = 20
                  if age >= 18:
                      print("Adult")
                  elif age >= 13:
                      print("Teen")
                  else:
                      print("Child")
                  ~~~
                `,
              },
              {
                title: 'for and while loops',
                minutes: 12,
                content: md`
                  # for and while loops

                  ~~~python
                  for i in range(3):
                      print(i)

                  n = 3
                  while n > 0:
                      n -= 1
                  ~~~
                `,
              },
            ],
            exercises: [
              {
                title: 'Even or odd',
                difficulty: B,
                lesson: 0,
                description: 'Classify a number.',
                instructions: 'Print `even` or `odd` for the given integer.',
                samples: [{ input: '7', output: 'odd' }],
                maxScore: 10,
                languages: [
                  { profile: 'python', starter: 'n = int(input())\n' },
                ],
              },
            ],
          },
        ],
      },
      {
        title: 'Data Structures in Python',
        description: 'Lists, dictionaries and sets.',
        modules: [
          {
            title: 'Lists and dictionaries',
            description: 'Collections you will use every day.',
            lessons: [
              {
                title: 'Lists',
                minutes: 10,
                content: md`
                  # Lists

                  ~~~python
                  scores = [90, 72, 85]
                  scores.append(60)
                  print(sorted(scores))
                  ~~~
                `,
              },
              {
                title: 'Dictionaries',
                minutes: 12,
                content: md`
                  # Dictionaries

                  ~~~python
                  ages = {"ada": 36, "alan": 41}
                  for name, age in ages.items():
                      print(name, age)
                  ~~~
                `,
              },
            ],
            exercises: [
              {
                title: 'Word counter',
                difficulty: I,
                lesson: 1,
                description: 'Count how often each word appears.',
                instructions:
                  'Read a sentence and print each distinct word with its count, in order of first appearance.',
                samples: [
                  {
                    input: 'the cat and the hat',
                    output: 'the 2\ncat 1\nand 1\nhat 1',
                  },
                ],
                maxScore: 40,
                languages: [
                  { profile: 'python', starter: 'words = input().split()\n' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    key: 'backend',
    title: 'Backend with Node.js',
    description: 'Servers, files and APIs with JavaScript on the server.',
    difficulty: I,
    courses: [
      {
        title: 'Node.js Fundamentals',
        description: 'Modules, the file system and asynchronous code.',
        modules: [
          {
            title: 'Asynchronous JavaScript',
            description: 'Callbacks, promises and async/await.',
            lessons: [
              {
                title: 'Promises',
                minutes: 15,
                content: md`
                  # Promises

                  ~~~js
                  const wait = (ms) =>
                    new Promise((resolve) => setTimeout(resolve, ms));
                  wait(500).then(() => console.log('done'));
                  ~~~
                `,
              },
              {
                title: 'async and await',
                minutes: 12,
                content: md`
                  # async and await

                  ~~~js
                  async function main() {
                    await wait(500);
                    console.log('done');
                  }
                  ~~~
                `,
              },
            ],
            exercises: [
              {
                title: 'Reverse each line',
                difficulty: I,
                lesson: 1,
                description: 'Read standard input and reverse every line.',
                instructions: 'Print each input line reversed.',
                samples: [{ input: 'abc\nhello', output: 'cba\nolleh' }],
                maxScore: 20,
                languages: [
                  {
                    profile: 'js-node',
                    starter:
                      'const lines = require("fs").readFileSync(0, "utf8").split("\\n");\n',
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    key: 'algorithms',
    title: 'Algorithms & Problem Solving',
    description:
      'Sorting, searching and dynamic programming for interviews and contests.',
    difficulty: A,
    courses: [
      {
        title: 'Searching and Sorting',
        description: 'Binary search and the classic sorts.',
        modules: [
          {
            title: 'Binary search',
            description: 'Halve the problem every step.',
            lessons: [
              {
                title: 'How binary search works',
                minutes: 15,
                content: md`
                  # How binary search works

                  ~~~python
                  def search(items, target):
                      lo, hi = 0, len(items) - 1
                      while lo <= hi:
                          mid = (lo + hi) // 2
                          if items[mid] == target:
                              return mid
                          if items[mid] < target:
                              lo = mid + 1
                          else:
                              hi = mid - 1
                      return -1
                  ~~~

                  Runs in **O(log n)** on a sorted list.
                `,
              },
            ],
            exercises: [
              {
                title: 'First occurrence',
                difficulty: A,
                lesson: 0,
                description:
                  'Find the first index of a value in a sorted list.',
                instructions:
                  'The first line holds n and a target; the second, n sorted integers. Print the first index of the target, or -1.',
                samples: [{ input: '5 3\n1 3 3 3 9', output: '1' }],
                maxScore: 100,
                timeLimit: 1000,
                memoryLimit: 128,
                languages: [
                  {
                    profile: 'python',
                    starter: 'n, target = map(int, input().split())\n',
                  },
                  {
                    profile: 'js-node',
                    starter:
                      'const input = require("fs").readFileSync(0, "utf8");\n',
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    key: 'mobile',
    title: 'Mobile Apps (coming soon)',
    description: 'A draft path that must never appear in the catalog.',
    difficulty: I,
    status: PublicationStatus.DRAFT,
    courses: [],
  },
];
