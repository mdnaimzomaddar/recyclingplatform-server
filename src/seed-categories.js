import mongoose from "mongoose";
import Category from "./models/Category.js";

await mongoose.connect(process.env.MONGODB_URI);
const list = [
  ["Plastic", "Bottles, containers and clean packaging.", ["PET bottles", "Food tubs"], 20],
  ["Paper", "Newspapers, books and cardboard.", ["Newspaper", "Cartons"], 12],
  ["Glass", "Empty bottles and jars.", ["Jars", "Drink bottles"], 8],
  ["Metal", "Cans and household scrap.", ["Drink cans", "Tins"], 35],
];
for (const [name, description, examples, pricePerKg] of list) {
  await Category.updateOne(
    { name },
    { $setOnInsert: { description, examples, pricePerKg, image: "/hero.jpg", isActive: true } },
    { upsert: true }
  );
}
console.log("Categories added");
await mongoose.disconnect();