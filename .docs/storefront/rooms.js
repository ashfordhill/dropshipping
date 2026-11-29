// Coordinates are in the 1024 × 1536 illustration. Each outline includes the furniture itself.
export const rooms = {
  bathroom: {
    name: "Bathroom", title: "Bathroom shelf",
    outline: "M16 209 133 157 133 118 366 24 430 46 430 81 616 149 616 508 495 577 416 524 16 404Z",
    pin: [288, 295], leader: "M288 295 311 370 326 370", sign: [326, 370, 263],
  },
  kitchen: {
    name: "Kitchen", title: "Kitchen shelf",
    outline: "M615 158 729 109 1010 208 1010 684 865 731 601 645 580 629 509 649 421 601 536 526 615 486Z",
    pin: [865, 401], leader: "M865 401 919 545 903 588", sign: [688, 588, 215],
  },
  plants: {
    name: "Plants", title: "Plant shelf",
    outline: "M17 423 89 421 139 376 202 383 242 418 333 446 388 496 404 603 384 691 333 767 321 837 227 901 42 977 17 913Z",
    pin: [149, 556], leader: "M149 556 192 627 210 627", sign: [210, 627, 187],
  },
  desk: {
    name: "Desk", title: "Desk shelf",
    outline: "M17 988 184 926 450 1017 456 1098 550 1140 612 1277 509 1440 375 1512 264 1512 16 1361Z",
    pin: [257, 1129], leader: "M257 1129 346 1240 376 1303", sign: [376, 1303, 160],
  },
  "games-toys": {
    name: "Games & Toys", title: "Games & Toys",
    outline: "M511 1015 581 950 581 623 620 610 1010 745 1010 1163 860 1241 694 1192 509 1104Z",
    pin: [754, 952], leader: "M754 952 725 1033 713 1074", sign: [563, 1105, 340],
  },
};

export function shelfTitle(room) {
  return Object.hasOwn(rooms, room) ? rooms[room].title : "All products";
}

export function roomPath(room = "all", query = "") {
  const path = room === "all" ? "/" : "/room/" + room;
  return query ? path + "?" + new URLSearchParams({ q: query }) : path;
}
