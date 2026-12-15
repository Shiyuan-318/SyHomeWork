/**
 * 六个科目的定义。顺序即页面上的排列顺序。
 * color 是科目的主题色，页面上通过 subject-<key> 类名使用。
 */

export const SUBJECTS = [
  { key: 'math', name: '数学', abbr: '数', color: '#3d7eff', placeholder: '记下今天要做的数学作业…' },
  { key: 'chinese', name: '语文', abbr: '语', color: '#ef5350', placeholder: '记下今天要做的语文作业…' },
  { key: 'english', name: '英语', abbr: '英', color: '#9b5cf6', placeholder: '记下今天要做的英语作业…' },
  { key: 'physics', name: '物理', abbr: '物', color: '#0fb5c9', placeholder: '记下今天要做的物理作业…' },
  { key: 'chemistry', name: '化学', abbr: '化', color: '#2fb26b', placeholder: '记下今天要做的化学作业…' },
  { key: 'geography', name: '地理', abbr: '地', color: '#e9a23b', placeholder: '记下今天要做的地理作业…' },
];

export const SUBJECT_KEYS = SUBJECTS.map((subject) => subject.key);

export const SUBJECT_BY_KEY = new Map(SUBJECTS.map((subject) => [subject.key, subject]));
