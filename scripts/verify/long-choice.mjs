// Expand the authored envelope question in a disposable copy for desktop checks.
export function longChoice(course) {
  const copy = structuredClone(course);
  const q = copy.lessons[0].questions.find(item => item.id === "envelope");
  copy.lessons[0].questions = [q];
  q.options = [
    ...q.options.map(({ setting, ...option }, i) => ({
      ...option,
      label: option.label + " " + [
        "because both a star and a ticket leave the drum after the first successful draw.",
        "because spinning the drum again makes every ticket equally likely, just as on the first draw.",
        "because the host removes a star but the drum started with eleven tickets in total.",
      ][i],
    })),
    { id: "conditional", label: "3/10 because once the first ticket is a star, three of the ten remaining tickets have stars.", rationale: "That answers a different question. If someone already told you the first ticket was a star, only the second draw would be uncertain. Here you still need the first star." },
    { id: "reverse", label: "4/11 × 4/10 because the first ticket is gone, leaving just ten tickets available for the second draw.", rationale: "Four stars would remain if the first ticket were plain. To win twice the first ticket has to be a star, leaving only three stars in the drum." },
    { id: "order", label: "2 × 4/11 × 3/10 because the two winning tickets can be drawn in either order and both orders count.", rationale: "The first factor already allows any of the four stars to come first. The second allows any of the other three. The product includes both orders, so doubling counts every winning pair twice." },
  ];
  return copy;
}
