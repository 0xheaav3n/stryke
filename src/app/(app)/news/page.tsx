import { redirect } from "next/navigation";

/** L'onglet Actualité a laissé sa place au Classement : les anciens liens y mènent. */
export default function NewsPage() {
  redirect("/classement");
}
