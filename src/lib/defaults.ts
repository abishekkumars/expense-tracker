import type { TxType } from './schema';

/** ezBookkeeping's default category tree (src/consts/category.ts), used to seed a new sheet. */
export const DEFAULT_CATEGORIES: Record<TxType, Array<[string, string[]]>> = {
  Expense: [
    ['Food & Drink', ['Food', 'Drink', 'Fruit & Snack']],
    ['Clothing & Appearance', ['Clothing', 'Jewelry', 'Cosmetic', 'Hair Cuts & Salon']],
    ['Housing & Houseware', ['Houseware', 'Electronics', 'Repairs & Maintenance', 'Housekeeping Services', 'Utilities Expense', 'Rent & Mortgage']],
    ['Transportation', ['Public Transit', 'Taxi & Car Rental', 'Personal Car Expense', 'Train Tickets', 'Airline Tickets']],
    ['Communication', ['Telephone Bill', 'Internet Bill', 'Express Fee']],
    ['Entertainment', ['Sports & Fitness', 'Party Expense', 'Movies & Shows', 'Toys & Games', 'Subscriptions', 'Pet Expense', 'Travelling']],
    ['Education & Studying', ['Books & Newspaper & Magazines', 'Training Courses', 'Certification & Examination']],
    ['Gifts & Donations', ['Gifts', 'Donations']],
    ['Medical & Healthcare', ['Diagnosis & Treatment', 'Medications', 'Medical Devices']],
    ['Finance & Insurance', ['Tax Expense', 'Service Charge', 'Insurance Expense', 'Interest Expense', 'Compensation & Fine']],
    ['Miscellaneous', ['Other Expense']]
  ],
  Income: [
    ['Occupational Earnings', ['Salary Income', 'Bonus Income', 'Overtime Pay', 'Side Job Income']],
    ['Finance & Investment', ['Investment Income', 'Rental Income', 'Interest Income']],
    ['Miscellaneous', ['Gift & Lucky Money', 'Winnings Income', 'Windfall', 'Other Income']]
  ],
  Transfer: [
    ['General Transfer', ['Bank Transfer', 'Credit Card Repayment', 'Deposits & Withdrawals']],
    ['Loan & Debt', ['Borrowing Money', 'Lending Money', 'Repayment', 'Debt Collection']],
    ['Miscellaneous', ['Out-of-Pocket Expense', 'Reimbursement', 'Other Transfer']]
  ]
};

export const DEFAULT_ACCOUNTS: Array<[string, string]> = [
  ['Cash', 'INR'],
  ['Bank', 'INR']
];
