/** Canonical activity registry. Existing assets are candidates, not print-approved.
 * Keep stable IDs and do not replace existing consumer libraries until explicitly migrated.
 * Paths are repository-relative; resolve via a bundler or server asset loader, not browser URLs.
 */
export type ActivityReviewStatus = 'needs-review' | 'approved' | 'needs-redraw' | 'missing';
export type ActivityCategory = 'morning' | 'afterschool' | 'bedtime' | 'chores';
export interface RoutineActivity { id: string; label: string; categories: readonly ActivityCategory[]; keywords: readonly string[]; iconSvgPath: string | null; iconRasterPath: string | null; editable: boolean; posterEnabled: boolean; cardEnabled: boolean; appEnabled: boolean; status: ActivityReviewStatus; }
export const ROUTINE_ACTIVITY_LIBRARY: readonly RoutineActivity[] = [
  {
    "id": "wake-up",
    "label": "Wake up",
    "categories": [
      "morning"
    ],
    "keywords": [
      "wake up"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/v2/masters/wake-up.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "make-bed",
    "label": "Make my bed",
    "categories": [
      "morning",
      "chores"
    ],
    "keywords": [
      "make bed",
      "make my bed"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/made-bed.svg",
    "iconRasterPath": "assets/icons/ofc/march/make-bed.webp",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "get-dressed",
    "label": "Get dressed",
    "categories": [
      "morning"
    ],
    "keywords": [
      "get dressed"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/shirt.svg",
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/get-dressed.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "brush-teeth",
    "label": "Brush my teeth",
    "categories": [
      "morning",
      "bedtime"
    ],
    "keywords": [
      "brush teeth",
      "brush my teeth"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/toothbrush.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/toothbrush.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "comb-hair",
    "label": "Comb my hair",
    "categories": [
      "morning"
    ],
    "keywords": [
      "comb hair",
      "comb my hair"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/comb-hair.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "wash-hands",
    "label": "Wash my hands",
    "categories": [
      "morning",
      "afterschool",
      "bedtime"
    ],
    "keywords": [
      "wash hands",
      "wash my hands"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/washing-hands.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/washing-hands.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "eat-breakfast",
    "label": "Eat breakfast",
    "categories": [
      "morning"
    ],
    "keywords": [
      "eat breakfast"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/breakfast-bowl.svg",
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/eat-breakfast.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "fill-water-bottle",
    "label": "Fill my water bottle",
    "categories": [
      "morning",
      "bedtime"
    ],
    "keywords": [
      "fill water bottle",
      "fill my water bottle"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/water-bottle.svg",
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/fill-water-bottle.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "pack-school-bag",
    "label": "Pack my backpack",
    "categories": [
      "morning",
      "bedtime"
    ],
    "keywords": [
      "pack school bag",
      "pack my backpack"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/backpack.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/backpack.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "put-on-shoes",
    "label": "Put on my shoes",
    "categories": [
      "morning"
    ],
    "keywords": [
      "put on shoes",
      "put on my shoes"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/sneakers.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/putting-on-shoes.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "put-on-coat",
    "label": "Put on my coat",
    "categories": [
      "morning"
    ],
    "keywords": [
      "put on coat",
      "put on my coat"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/coat.svg",
    "iconRasterPath": null,
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "pack-lunch",
    "label": "Pack my lunch",
    "categories": [
      "morning"
    ],
    "keywords": [
      "pack lunch",
      "pack my lunch"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/lunchbox.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/lunch-box.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "unpack-backpack",
    "label": "Unpack my backpack",
    "categories": [
      "afterschool"
    ],
    "keywords": [
      "unpack backpack",
      "unpack my backpack"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/unpack-backpack.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "shoes-and-coat-away",
    "label": "Put shoes and coat away",
    "categories": [
      "afterschool"
    ],
    "keywords": [
      "shoes and coat away",
      "put shoes and coat away"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/v2/masters/png-1024/shoes-and-coat-away.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "eat-a-snack",
    "label": "Eat a snack",
    "categories": [
      "afterschool"
    ],
    "keywords": [
      "eat a snack"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/eat-a-snack.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "homework",
    "label": "Do my homework",
    "categories": [
      "afterschool"
    ],
    "keywords": [
      "homework",
      "do my homework"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/school-notebook.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/doing-homework.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "read-a-book",
    "label": "Read a book",
    "categories": [
      "afterschool",
      "bedtime"
    ],
    "keywords": [
      "read a book"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/book.svg",
    "iconRasterPath": null,
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "free-play",
    "label": "Play",
    "categories": [
      "afterschool"
    ],
    "keywords": [
      "free play",
      "play"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/free-play.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "practice-music",
    "label": "Practice music",
    "categories": [
      "afterschool"
    ],
    "keywords": [
      "practice music"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/v2/masters/png-1024/practice-music.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "ride-bike",
    "label": "Ride my bike",
    "categories": [
      "afterschool"
    ],
    "keywords": [
      "ride bike",
      "ride my bike"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/bike.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/bicycle.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "put-away-toys",
    "label": "Put toys away",
    "categories": [
      "afterschool",
      "bedtime",
      "chores"
    ],
    "keywords": [
      "put away toys",
      "put toys away"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/put-away-toys.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "feed-pets",
    "label": "Feed the pets",
    "categories": [
      "morning",
      "afterschool",
      "chores"
    ],
    "keywords": [
      "feed pets",
      "feed the pets"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/feed-pets.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "bath-or-shower",
    "label": "Take a bath or shower",
    "categories": [
      "bedtime"
    ],
    "keywords": [
      "bath or shower",
      "take a bath or shower"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/routines/bath-or-shower.jpg",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "put-on-pajamas",
    "label": "Put on pajamas",
    "categories": [
      "bedtime"
    ],
    "keywords": [
      "put on pajamas"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/pajamas.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/pajamas.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "clothes-in-hamper",
    "label": "Put clothes in the hamper",
    "categories": [
      "bedtime",
      "chores"
    ],
    "keywords": [
      "clothes in hamper",
      "put clothes in the hamper"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/clothes-in-hamper.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "lay-out-clothes",
    "label": "Lay out tomorrow’s clothes",
    "categories": [
      "bedtime"
    ],
    "keywords": [
      "lay out clothes",
      "lay out tomorrow’s clothes"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/lay-out-clothes.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "prayer-or-gratitude",
    "label": "Pray or give thanks",
    "categories": [
      "bedtime"
    ],
    "keywords": [
      "prayer or gratitude",
      "pray or give thanks"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/v2/masters/png-1024/prayer-or-gratitude.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "screens-off",
    "label": "Turn screens off",
    "categories": [
      "bedtime"
    ],
    "keywords": [
      "screens off",
      "turn screens off"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/v2/masters/png-1024/screens-off.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "lights-out",
    "label": "Turn lights out",
    "categories": [
      "bedtime"
    ],
    "keywords": [
      "lights out",
      "turn lights out"
    ],
    "iconSvgPath": null,
    "iconRasterPath": null,
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "missing"
  },
  {
    "id": "quiet-time",
    "label": "Have quiet time",
    "categories": [
      "afterschool",
      "bedtime"
    ],
    "keywords": [
      "quiet time",
      "have quiet time"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/quiet-time.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/quiet-time.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "clear-dishes",
    "label": "Clear my dishes",
    "categories": [
      "chores",
      "afterschool"
    ],
    "keywords": [
      "clear dishes",
      "clear my dishes"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/clear-dishes.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "set-table",
    "label": "Set the table",
    "categories": [
      "chores"
    ],
    "keywords": [
      "set table",
      "set the table"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/set-table.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "wipe-counter",
    "label": "Wipe the counter",
    "categories": [
      "chores"
    ],
    "keywords": [
      "wipe counter",
      "wipe the counter"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/spray-bottle-cloth.svg",
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/wipe-counter.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "wash-dishes",
    "label": "Wash dishes",
    "categories": [
      "chores"
    ],
    "keywords": [
      "wash dishes"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/washing-dishes.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "empty-dishwasher",
    "label": "Empty the dishwasher",
    "categories": [
      "chores"
    ],
    "keywords": [
      "empty dishwasher",
      "empty the dishwasher"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/march/empty-dishwasher.webp",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "take-out-trash",
    "label": "Take out the trash",
    "categories": [
      "chores"
    ],
    "keywords": [
      "take out trash",
      "take out the trash"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/trash-bin.svg",
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/take-out-trash.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "dust-furniture",
    "label": "Dust furniture",
    "categories": [
      "chores"
    ],
    "keywords": [
      "dust furniture"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/dust-furniture.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "vacuum",
    "label": "Vacuum the floor",
    "categories": [
      "chores"
    ],
    "keywords": [
      "vacuum",
      "vacuum the floor"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/vacuum-cleaner.svg",
    "iconRasterPath": "assets/icons/ofc/march/vacuum.webp",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "clean-floor",
    "label": "Clean the floor",
    "categories": [
      "chores"
    ],
    "keywords": [
      "clean floor",
      "clean the floor"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/clean-floor.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "wipe-sink",
    "label": "Wipe the sink",
    "categories": [
      "chores"
    ],
    "keywords": [
      "wipe sink",
      "wipe the sink"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/march/wipe-sink.webp",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "tidy-desk",
    "label": "Tidy my desk",
    "categories": [
      "chores"
    ],
    "keywords": [
      "tidy desk",
      "tidy my desk"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/march/tidy-desk.webp",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "fold-clothes",
    "label": "Fold clothes",
    "categories": [
      "chores"
    ],
    "keywords": [
      "fold clothes"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/folded-clothes.svg",
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/stack-of-clothes.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "put-clothes-away",
    "label": "Put clothes away",
    "categories": [
      "chores"
    ],
    "keywords": [
      "put clothes away"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/march/clothes-away.webp",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "make-dinner",
    "label": "Help make dinner",
    "categories": [
      "chores"
    ],
    "keywords": [
      "make dinner",
      "help make dinner"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/cooking-pot.svg",
    "iconRasterPath": "assets/icons/ofc/march/make-dinner.webp",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "help-sibling",
    "label": "Help my sibling",
    "categories": [
      "chores"
    ],
    "keywords": [
      "help sibling",
      "help my sibling"
    ],
    "iconSvgPath": null,
    "iconRasterPath": null,
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "missing"
  },
  {
    "id": "tidy-room",
    "label": "Tidy my room",
    "categories": [
      "bedtime",
      "chores"
    ],
    "keywords": [
      "tidy room",
      "tidy my room"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/v2/masters/bedroom.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "clear-floor",
    "label": "Clear my floor",
    "categories": [
      "chores",
      "bedtime"
    ],
    "keywords": [
      "clear floor",
      "clear my floor"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/updatedicons/png/clear-floor.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "sort-laundry",
    "label": "Sort laundry",
    "categories": [
      "chores"
    ],
    "keywords": [
      "sort laundry"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "assets/icons/ofc/updatedicons/svg/sort-laundry.webp",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "plan-the-week",
    "label": "Plan the week",
    "categories": [
      "chores"
    ],
    "keywords": [
      "plan the week"
    ],
    "iconSvgPath": null,
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/plan-the-week.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  },
  {
    "id": "grocery-shopping",
    "label": "Help with grocery shopping",
    "categories": [
      "chores"
    ],
    "keywords": [
      "grocery shopping",
      "help with grocery shopping"
    ],
    "iconSvgPath": "assets/icons/ofc/updatedicons/svg/grocery-bag-with-produce.svg",
    "iconRasterPath": "public/assets/icons/ofc/v2/routines/grocery-shopping.png",
    "editable": true,
    "posterEnabled": false,
    "cardEnabled": false,
    "appEnabled": false,
    "status": "needs-review"
  }
];
export const routineActivityById = (id: string) => ROUTINE_ACTIVITY_LIBRARY.find(activity => activity.id === id);
export const approvedPosterActivities = () => ROUTINE_ACTIVITY_LIBRARY.filter(activity => activity.status === 'approved' && activity.posterEnabled);
