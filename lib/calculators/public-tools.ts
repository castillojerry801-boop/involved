export const tools = [
  {
    slug: 'tdee-calculator', name: 'TDEE Calculator',
    intro: 'Estimate how many calories you burn in a typical day, including activity.',
    note: 'Total daily energy expenditure (TDEE) includes the energy you use at rest and while moving. Involved multiplies your Mifflin–St Jeor resting estimate by an activity factor. Choose a typical week, including rest days. Your actual needs can vary.',
  },
  {
    slug: 'macro-calculator', name: 'Macro Calculator',
    intro: 'Convert a daily calorie amount into grams of protein, carbs and fat.',
    note: 'Each preset splits your calories by percentage. Protein and carbohydrate each provide about 4 calories per gram, and fat provides 9. Rounding to whole grams can change the total slightly. These splits are examples, not individual prescriptions.',
  },
  {
    slug: 'bmr-calculator', name: 'BMR Calculator',
    intro: 'Estimate how much energy your body uses at rest.',
    note: 'Basal metabolic rate (BMR) describes the energy needed for basic functions like breathing. This tool uses the Mifflin–St Jeor equation to approximate resting energy. It excludes daily activity, so use the TDEE calculator for a full-day estimate.',
  },
  {
    slug: 'one-rep-max-calculator', name: 'One Rep Max Calculator',
    intro: 'Estimate your one-rep max from a recent set of 1 to 12 reps.',
    note: 'Use the total weight lifted, including the bar. For multiple reps, the Epley formula multiplies the weight by one plus reps divided by 30. For a single rep, the result is the weight you lifted. Compare estimates for the same exercise over time.',
  },
  {
    slug: 'heart-rate-zones', name: 'Heart Rate Zone Calculator',
    intro: 'Find your five estimated training zones in beats per minute.',
    note: 'The Tanaka formula estimates maximum heart rate as 208 minus 0.7 times your age. Zones are percentages of that estimate. Your measured maximum can differ, and some medications affect heart rate. Use these ranges as a general guide.',
  },
  {
    slug: 'pace-calculator', name: 'Running Pace Calculator',
    intro: 'Turn distance and elapsed time into pace per mile and kilometer.',
    note: 'Average pace divides your total time by distance. For example, a 30-minute 5K averages 6 minutes per kilometer. Include breaks for race pace, or use moving time to compare training runs.',
  },
  {
    slug: 'weight-goal-calculator', name: 'Weight Goal Calculator',
    intro: 'Estimate a timeline from a weight change and a weekly rate.',
    note: 'The calculation divides the difference between the two weights by your chosen weekly change and rounds up to full weeks. Real changes are rarely linear. This tool cannot determine a healthy goal or rate for you. Discuss those choices with a qualified clinician.',
  },
] as const
export type ToolSlug = typeof tools[number]['slug']
