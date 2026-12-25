/**
 * The import, export or copy button with this text or label. Chooses the file
 * type that has it, as a user does before they can select the button.
 */
export function findFileActionButton(
  containerEl: HTMLElement,
  label: string,
): HTMLButtonElement | undefined {
  const find = () =>
    Array.from(containerEl.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) =>
        button.textContent?.trim() === label ||
        button.getAttribute("aria-label") === label,
    );
  const fileType = containerEl.querySelector("select");
  for (const option of Array.from(fileType?.options ?? [])) {
    if (find()) break;
    if (!fileType) break;
    fileType.value = option.value;
    fileType.dispatchEvent(new Event("change"));
  }
  return find();
}
