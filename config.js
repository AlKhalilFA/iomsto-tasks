// إعدادات Firebase لمشروع iomsto-tasks
// هذه القيم عامة بطبيعتها وليست سرًّا؛ الحماية الحقيقية في قواعد Firestore (firestore.rules)
export const firebaseConfig = {
  apiKey: "AIzaSyCF3yrWG20yPcRnnS5gaYWX0nqOWiku38E",
  authDomain: "iomsto-tasks.firebaseapp.com",
  projectId: "iomsto-tasks",
  storageBucket: "iomsto-tasks.firebasestorage.app",
  messagingSenderId: "1045330956773",
  appId: "1:1045330956773:web:689d542d9e217036471f0c"
};

export const DOMAIN = "iomsto.team";

// الأعضاء وأدوارهم في الموقع
// approver: يرى كل شيء ويعتمد أو يُرجع
// member: يحدّث مهامه فقط ويرسلها للاعتماد
// commenter: يقرأ ويعلّق فقط
export const PEOPLE = {
  khalil: { email: "khalil@iomsto.team", name: "خليل الخولي", role: "approver", title: "محلل النظام ومنسق المشروع" },
  hamdi:  { email: "hamdi@iomsto.team",  name: "حمدي جربان",  role: "member",    title: "مسؤول الواجهة الخلفية (Backend)" },
  hisham: { email: "hisham@iomsto.team", name: "هشام الأديب", role: "member",    title: "مسؤول الواجهة الأمامية (Frontend)" },
  yasser: { email: "yasser@iomsto.team", name: "ياسر السري",  role: "commenter", title: "عضو الفريق" },
  marwan: { email: "marwan@iomsto.team", name: "مروان الأنسي", role: "commenter", title: "عضو الفريق" }
};

// الدورات (Sprints) كما في وثيقة المهام
export const SPRINTS = [
  { n: 0, from: "2027-01-18", to: "2027-01-31", label: "من 18 إلى 31 يناير 2027", focus: "بيئة التطوير والهيكل الأساسي" },
  { n: 1, from: "2027-02-01", to: "2027-02-14", label: "من 1 إلى 14 فبراير", focus: "الهوية والصلاحيات والتدقيق والملفات" },
  { n: 2, from: "2027-02-15", to: "2027-02-28", label: "من 15 إلى 28 فبراير", focus: "الهيكل التنظيمي والموظفون والإشعارات" },
  { n: 3, from: "2027-03-01", to: "2027-03-14", label: "من 1 إلى 14 مارس", focus: "المشاريع والفرق" },
  { n: 4, from: "2027-03-15", to: "2027-03-28", label: "من 15 إلى 28 مارس", focus: "المهام وسجل الوقت ومحرك سير العمل" },
  { n: 5, from: "2027-03-29", to: "2027-04-11", label: "من 29 مارس إلى 11 أبريل", focus: "الطلبات وأساس تكامل Gitea، ونشر تجريبي أول" },
  { n: 6, from: "2027-04-12", to: "2027-04-25", label: "من 12 إلى 25 أبريل", focus: "ربط Git بالمهام، والميزانية والتكاليف" },
  { n: 7, from: "2027-04-26", to: "2027-05-09", label: "من 26 أبريل إلى 9 مايو", focus: "الإجازات والحضور، المراحل والمخاطر، البريد" },
  { n: 8, from: "2027-05-10", to: "2027-05-23", label: "من 10 إلى 23 مايو", focus: "الوحدات الموسعة بنسخة مبسطة" },
  { n: 9, from: "2027-05-24", to: "2027-06-06", label: "من 24 مايو إلى 6 يونيو", focus: "اللوحات والتقارير وتثبيت النظام، ثم تجميد الميزات" }
];
export const PHASES = [
  { from: "2027-06-07", to: "2027-06-20", label: "الاختبار الشامل" },
  { from: "2027-06-21", to: "2027-07-04", label: "النشر واختبار القبول" }
];
