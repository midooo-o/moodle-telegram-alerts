// A real Zewail City gradebook (DSAI307, Fall 2026), captured with /grades?debug=1.
// Structure, ids, classes and grades are as Moodle returned them; only the user id is replaced.
//
// Statistical Inference (course category 9979)
// ├─ Classwork (9980)
// │  ├─ Quiz 1 (9984)        items hidden from students → only "Quiz 1 total" (4.00 / 5) shows
// │  ├─ Assignment (9982)    empty so far
// │  └─ Midterm (9983)       Midterm Grades 11.50 / 30
// ├─ Final Component (9981)  empty so far
// ├─ Assignment 1, 2, 3      not graded yet
// └─ Attendance Lab …        ignored

import { item } from '../helpers.js';

export const course = {
  id: 7,
  shortname: 'DSAI307-FALL2026-LCTR01',
  fullname: 'Statistical Inference-DSAI307-FALL2026-LCTR01',
  visible: 1,
  enddate: 0,
};

export function items() {
  return [
    item(9985, 'category', null, 4, 5, { categoryid: null, iteminstance: 9984 }),
    item(9986, 'category', null, null, 10, { categoryid: null, iteminstance: 9982 }),
    item(34685, 'mod', 'Midterm Grades', 11.5, 30, { categoryid: 9983, iteminstance: 34, itemmodule: 'lesson' }),
    item(9987, 'category', null, 11.5, 30, { categoryid: null, iteminstance: 9983 }),
    item(9983, 'category', null, 26.57, 60, { categoryid: null, iteminstance: 9980 }),
    item(9984, 'category', null, null, 40, { categoryid: null, iteminstance: 9981 }),
    item(31458, 'mod', 'Assignment 1', null, 10, { categoryid: 9979, iteminstance: 723, itemmodule: 'assign' }),
    item(31530, 'mod', 'Attendance Lab 2 & 3 - Section 3', null, 10, { categoryid: 9979, iteminstance: 188, itemmodule: 'attendance' }),
    item(33272, 'mod', 'Assignment 2', null, 10, { categoryid: 9979, iteminstance: 1892, itemmodule: 'assign' }),
    item(33965, 'mod', 'Assignment 3', null, 10, { categoryid: 9979, iteminstance: 2336, itemmodule: 'assign' }),
    item(9982, 'course', null, 26.57, 100, { categoryid: null, iteminstance: 9979 }),
  ];
}

const U = 42;
const heading = (l, cat, text) => ({
  itemname: { class: `level${l} d${l} b1b b1t category column-itemname`, id: `cat_${cat}_${U}`, content: text },
  parentcategories: [],
});
const leader = () => ({ leader: { class: 'leader' }, parentcategories: [] });
const total = (l, id, text) => ({
  itemname: { class: `level${l} d${l} baggt b2b column-itemname`, id: `row_${id}_${U}`, content: `<img alt="Aggregation">${text}` },
  parentcategories: [],
});
const row = (l, id, text, icon) => ({
  itemname: { class: `level${l} item b1b column-itemname`, id: `row_${id}_${U}`, content: `<img alt="${icon}">${text}` },
  parentcategories: [],
});

export const table = [
  heading(1, 9979, 'Statistical Inference-DSAI307-FALL2026-LCTR01'),
  leader(),
  heading(2, 9980, 'Classwork'),
  leader(),
  heading(3, 9984, 'Quiz 1'),
  leader(),
  total(3, 9985, 'Quiz 1 total'),
  heading(3, 9982, 'Assignment'),
  leader(),
  total(3, 9986, 'Assignment total'),
  heading(3, 9983, 'Midterm'),
  leader(),
  row(4, 34685, 'Midterm Grades', 'Lesson'),
  total(3, 9987, 'Midterm total'),
  total(2, 9983, 'Classwork total'),
  heading(2, 9981, 'Final Component'),
  leader(),
  total(2, 9984, 'Final Component total'),
  row(2, 31458, 'Assignment 1', 'Assignment'),
  row(2, 31530, 'Attendance Lab 2 &amp; 3 - Section 3', 'Attendance'),
  row(2, 33272, 'Assignment 2', 'Assignment'),
  row(2, 33965, 'Assignment 3', 'Assignment'),
  total(1, 9982, 'Course total'),
];
