/** Texts of Part 7 "Fun layer and UI/UX" (0.10.0): quick actions, grouped More. The guide: i18n-guide.ts. Merged into i18n.ts. */
export const UI_FA = {
  'ui.spentOfIncome': '{p} درآمد این ماه خرج شده',
  'ui.noIncomeYet': 'این ماه هنوز درآمدی ثبت نشده',
  'ui.groupMoney': 'پول من',
  'ui.groupPlan': 'برنامه‌ریزی',
  'ui.groupPhone': 'تنظیم و امنیت',
} as const;

export const UI_EN: Record<keyof typeof UI_FA, string> = {
  'ui.spentOfIncome': '{p} of this month’s income spent',
  'ui.noIncomeYet': 'No income recorded this month yet',
  'ui.groupMoney': 'My money',
  'ui.groupPlan': 'Planning',
  'ui.groupPhone': 'Setup and security',
};
