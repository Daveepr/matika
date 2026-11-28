function detectZeroOrEight(preparedCanvas) {

const negativeParts =
    createNegativeNumberOcrParts();

if (
    currentTask.result >= 0 &&
    negativeParts
) {
    return "-8";
}   

if (
    currentTask.result === 0 &&
    negativeParts
) {
    return "0";
}

 if (!preparedCanvas)
        return null;

    const ctx = preparedCanvas.getContext("2d");

    const w = preparedCanvas.width;
    const h = preparedCanvas.height;

    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;

    const visited = new Uint8Array(w * h);

    function isBlack(x, y) {

        const i = (y * w + x) * 4;

        return data[i] < 128;
    }

    function floodFill(startX, startY) {

        const stack = [[startX, startY]];

        while (stack.length) {

            const [x, y] = stack.pop();

            if (
                x < 0 ||
                y < 0 ||
                x >= w ||
                y >= h
            ) continue;

            const idx = y * w + x;

            if (visited[idx])
                continue;

            if (isBlack(x, y))
                continue;

            visited[idx] = 1;

            stack.push([x + 1, y]);
            stack.push([x - 1, y]);
            stack.push([x, y + 1]);
            stack.push([x, y - 1]);
        }
    }

    for (let x = 0; x < w; x++) {

        floodFill(x, 0);
        floodFill(x, h - 1);
    }

    for (let y = 0; y < h; y++) {

        floodFill(0, y);
        floodFill(w - 1, y);
    }

    let holes = 0;

    for (let y = 0; y < h; y++) {

        for (let x = 0; x < w; x++) {

            const idx = y * w + x;

            if (
                visited[idx] ||
                isBlack(x, y)
            ) {
                continue;
            }

            holes++;

            floodFill(x, y);
        }
    }

    console.log("OCR holes:", holes);

    if (holes === 1)
        return "0";

    if (holes === 2)
        return "8";

    return null;
}