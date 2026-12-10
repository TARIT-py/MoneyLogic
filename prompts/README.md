# Gemini prompt library

The workspace version identifiers below refer to prompts, independently of the configured Gemini model. Production uses the final expense prompt as its base, plus the selected role and any topic prompt.

| Prompt file | Version and purpose | Inputs | Expected output and use |
| --- | --- | --- | --- |
| [Initial expense analysis](01-expense-analysis-initial.md) | v1, preserved baseline | A fictional monthly evidence bundle | Free-form summary for the comparison exercise |
| [Improved expense analysis](02-expense-analysis-improved.md) | v2, role, categories, scope, and calculation restrictions | The same fictional monthly evidence bundle | A requested JSON summary, patterns, recommendations, and assumptions for comparison |
| [Final expense analysis](03-expense-analysis-final.md) | v3, evidence contracts, limitations, and responsible guidance | Selected month, profile, task, question, and calculated evidence | Validated analysis plan for production questions and fresh monthly analysis |
| [Budget planning](04-budget-planning.md) | v1, compare planned and actual spending | Selected month and budget evidence plus the final base and role prompts | Evidence-backed budget concerns and educational actions |
| [Financial explanation](05-financial-explanations.md) | v1, plain-language concepts | Question and profile. Concept-only mode has an empty evidence dictionary. | Relevant concept definitions, and applicable limitations |
| [Student profile](06-profile-student.md) | v1, student-oriented explanation style | Profile selection plus the underlying fictional evidence where relevant | The analysis plan prioritises applicable education, food, travel, and cash-flow topics |
| [Young professional profile](07-profile-young-professional.md) | v1, young-professional explanation style | Profile selection plus the underlying fictional evidence where relevant | The analysis plan prioritises applicable commitments, spending reviews, and regular budgeting habits |
| [Expense category suggestion](08-expense-category-suggestion.md) | v1, optional classification in the transaction editor | Fictional description and the allowed expense categories | A category or null, confidence, and a rationale code validated before review |

[Prompt comparison protocol and test results](../docs/prompt-engineering-evaluation.md)
