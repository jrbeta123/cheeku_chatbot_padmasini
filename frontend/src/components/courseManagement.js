export const COURSE_CATEGORIES = [
  {
    id: "Grammar",
    label: "Hindi Grammar",
    description: "Grammar lessons and learning resources",
  },
  {
    id: "Reading Comprehension",
    label: "Reading Comprehension",
    description: "Anuchhed and Gadya reading lessons",
  },
];

export function groupMaterialsByChapter(materials, category) {
  const chapters = new Map();

  materials
    .filter((material) => material.main_category === category)
    .forEach((material) => {
      const title = material.topic || material.chapter || "Untitled chapter";
      const subcategory = category === "Reading Comprehension"
        ? material.subcategory || "Other"
        : "";
      const id = JSON.stringify([subcategory, title]);
      const chapter = chapters.get(id) || {
        id,
        title,
        subcategory,
        materials: [],
      };

      chapter.materials.push(material);
      chapters.set(id, chapter);
    });

  return [...chapters.values()];
}
