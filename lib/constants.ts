export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const DAY_NAME_MATCHERS: ReadonlyArray<{
  name: string;
  day: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  aliases: readonly string[];
}> = [
  { name: "sunday", day: 0, aliases: ["sun"] },
  { name: "monday", day: 1, aliases: ["mon"] },
  { name: "tuesday", day: 2, aliases: ["tue", "tues"] },
  { name: "wednesday", day: 3, aliases: ["wed"] },
  { name: "thursday", day: 4, aliases: ["thu", "thur", "thurs"] },
  { name: "friday", day: 5, aliases: ["fri"] },
  { name: "saturday", day: 6, aliases: ["sat"] },
];
