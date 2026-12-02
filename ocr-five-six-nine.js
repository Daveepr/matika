(() => {
    const helpers = (() => {
function getStrokeComponents(sourceCanvas) {
    const { width, height } = sourceCanvas;
    const data = sourceCanvas.getContext("2d").getImageData(0, 0, width, height).data;
    const visited = new Uint8Array(width * height);
    const components = [];
    const minPixels = Math.max(40, Math.round(width * height * 0.00008));

    function isInk(index) {
        const offset = index * 4;
        return data[offset] + data[offset + 1] + data[offset + 2] > 180;
    }

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const start = y * width + x;
            if (visited[start] || !isInk(start)) continue;

            const stack = [start];
            visited[start] = 1;
            let minX = x, maxX = x, minY = y, maxY = y, count = 0;

            while (stack.length) {
                const current = stack.pop();
                count++;
                const cx = current % width;
                const cy = Math.floor(current / width);
                minX = Math.min(minX, cx);
                maxX = Math.max(maxX, cx);
                minY = Math.min(minY, cy);
                maxY = Math.max(maxY, cy);

                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        if (!dx && !dy) continue;
                        const nx = cx + dx, ny = cy + dy;
                        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                        const next = ny * width + nx;
                        if (!visited[next] && isInk(next)) {
                            visited[next] = 1;
                            stack.push(next);
                        }
                    }
                }
            }

            if (count >= minPixels) components.push({ minX, minY, maxX, maxY, count });
        }
    }
    return components.sort((a, b) => a.minX - b.minX);
}

function getDigitBounds(sourceCanvas) {
    const components = getStrokeComponents(sourceCanvas);
    let sign = "";
    let digitComponents = components;

    if (components.length >= 2) {
        const first = components[0];
        const firstWidth = first.maxX - first.minX + 1;
        const firstHeight = first.maxY - first.minY + 1;
        const looksLikeMinus = firstWidth > firstHeight * 2.2 && firstHeight < sourceCanvas.height * 0.18;
        if (looksLikeMinus) {
            sign = "-";
            digitComponents = components.slice(1);
        }
    }

    if (!digitComponents.length) return { sign, bounds: null };

    return {
        sign,
        bounds: {
            minX: Math.min(...digitComponents.map(item => item.minX)),
            minY: Math.min(...digitComponents.map(item => item.minY)),
            maxX: Math.max(...digitComponents.map(item => item.maxX)),
            maxY: Math.max(...digitComponents.map(item => item.maxY))
        }
    };
}

function prepareDigitCanvas(sourceCanvas, bounds) {
    if (!bounds) return null;

    const padding = Math.round(Math.max(sourceCanvas.width, sourceCanvas.height) * 0.04);
    const minX = Math.max(0, bounds.minX - padding);
    const minY = Math.max(0, bounds.minY - padding);
    const maxX = Math.min(sourceCanvas.width - 1, bounds.maxX + padding);
    const maxY = Math.min(sourceCanvas.height - 1, bounds.maxY + padding);
    const cropWidth = maxX - minX + 1;
    const cropHeight = maxY - minY + 1;

    const crop = document.createElement("canvas");
    crop.width = cropWidth;
    crop.height = cropHeight;
    const cropContext = crop.getContext("2d");
    cropContext.drawImage(sourceCanvas, minX, minY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);

    const image = cropContext.getImageData(0, 0, cropWidth, cropHeight);
    for (let i = 0; i < image.data.length; i += 4) {
        const brightness = image.data[i] + image.data[i + 1] + image.data[i + 2];
        const value = brightness > 260 ? 0 : 255;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
        image.data[i + 3] = 255;
    }
    cropContext.putImageData(image, 0, 0);

    const output = document.createElement("canvas");
    const scale = 4;
    const targetWidth = Math.max(260, cropWidth * scale);
    const targetHeight = Math.max(260, cropHeight * scale);
    const side = Math.max(targetWidth, targetHeight);
    const margin = Math.round(side * 0.12);
    output.width = side + margin * 2;
    output.height = side + margin * 2;

    const outputContext = output.getContext("2d");
    outputContext.fillStyle = "#fff";
    outputContext.fillRect(0, 0, output.width, output.height);
    outputContext.drawImage(
        crop,
        margin + Math.round((side - targetWidth) / 2),
        margin + Math.round((side - targetHeight) / 2),
        targetWidth,
        targetHeight
    );

    const prepared = outputContext.getImageData(0, 0, output.width, output.height);
    for (let i = 0; i < prepared.data.length; i += 4) {
        const value = prepared.data[i] < 128 ? 0 : 255;
        prepared.data[i] = prepared.data[i + 1] = prepared.data[i + 2] = value;
        prepared.data[i + 3] = 255;
    }
    outputContext.putImageData(prepared, 0, 0);
    return output;
}

function analyzeDigitHoles(preparedCanvas) {
    const { width: w, height: h } = preparedCanvas;
    if (!w || !h) return null;

    const data = preparedCanvas.getContext("2d").getImageData(0, 0, w, h).data;
    const ink = new Uint8Array(w * h);
    let minX = w, minY = h, maxX = -1, maxY = -1;
    let totalInk = 0;

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4] >= 128) continue;
            ink[y * w + x] = 1;
            totalInk++;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }
    }
    if (!totalInk) return null;

    const visited = new Uint8Array(w * h);

    function floodOutside(startX, startY) {
        const start = startY * w + startX;
        if (visited[start] || ink[start]) return;
        const stack = [start];
        visited[start] = 1;
        while (stack.length) {
            const index = stack.pop();
            const x = index % w;
            const y = Math.floor(index / w);
            const neighbors = [
                [x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]
            ];
            for (const [nx, ny] of neighbors) {
                if (nx < minX || ny < minY || nx > maxX || ny > maxY) continue;
                const next = ny * w + nx;
                if (visited[next] || ink[next]) continue;
                visited[next] = 1;
                stack.push(next);
            }
        }
    }

    for (let x = minX; x <= maxX; x++) {
        floodOutside(x, minY);
        floodOutside(x, maxY);
    }
    for (let y = minY; y <= maxY; y++) {
        floodOutside(minX, y);
        floodOutside(maxX, y);
    }

    const holes = [];
    for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
            const index = y * w + x;
            if (visited[index] || ink[index]) continue;

            const stack = [index];
            visited[index] = 1;
            let count = 0, sumY = 0;
            while (stack.length) {
                const current = stack.pop();
                const cx = current % w;
                const cy = Math.floor(current / w);
                count++;
                sumY += cy;

                for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
                    if (nx < minX || ny < minY || nx > maxX || ny > maxY) continue;
                    const next = ny * w + nx;
                    if (visited[next] || ink[next]) continue;
                    visited[next] = 1;
                    stack.push(next);
                }
            }
            holes.push({ y: sumY / count, size: count });
        }
    }

    return {
        holes,
        minX, minY, maxX, maxY,
        boxW: maxX - minX + 1,
        boxH: maxY - minY + 1,
        ink
    };
}

        return { getDigitBounds, prepareDigitCanvas, analyzeDigitHoles };
    })();

    function recognize(sourceCanvas) {
        const { sign, bounds } = helpers.getDigitBounds(sourceCanvas);
        if (!bounds) return "";

        const prepared = helpers.prepareDigitCanvas(sourceCanvas, bounds);
        if (!prepared) return "";

        const analysis = helpers.analyzeDigitHoles(prepared);
        if (!analysis) return "";

        let digit = null;

        if (analysis.holes.length === 1) {
            const normalizedY = (analysis.holes[0].y - analysis.minY) / analysis.boxH;
            if (normalizedY < 0.40) digit = "9";
            else if (normalizedY > 0.60) digit = "6";
        } else if (analysis.holes.length === 0) {
            const { minX, minY, maxX, maxY, boxW, boxH, ink } = analysis;
            const w = prepared.width;

            function rowDensity(from, to) {
                let count = 0, area = 0;
                const y1 = minY + Math.floor(boxH * from);
                const y2 = Math.min(maxY, minY + Math.ceil(boxH * to));
                for (let y = y1; y <= y2; y++) {
                    for (let x = minX; x <= maxX; x++) {
                        area++;
                        if (ink[y * w + x]) count++;
                    }
                }
                return area ? count / area : 0;
            }

            function columnDensity(from, to) {
                let count = 0, area = 0;
                const x1 = minX + Math.floor(boxW * from);
                const x2 = Math.min(maxX, minX + Math.ceil(boxW * to));
                for (let x = x1; x <= x2; x++) {
                    for (let y = minY; y <= maxY; y++) {
                        area++;
                        if (ink[y * w + x]) count++;
                    }
                }
                return area ? count / area : 0;
            }

            const top = rowDensity(0, 0.25);
            const middle = rowDensity(0.38, 0.62);
            const bottom = rowDensity(0.75, 1);
            const left = columnDensity(0, 0.30);
            const right = columnDensity(0.70, 1);

            const hasHorizontalBars = top > 0.10 && middle > 0.10 && bottom > 0.08;
            const hasTypicalSides = left > 0.07 && right > 0.035;
            if (hasHorizontalBars && hasTypicalSides) digit = "5";
        }

        return digit ? sign + digit : "";
    }

    window.HravaMatikaOCRFiveSixNine = { recognize };
})();
