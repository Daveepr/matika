(() => {
    let workerPromise = null;
    let libraryPromise = null;

    function loadTesseract() {
        if (!libraryPromise) {
            if (window.Tesseract) {
                libraryPromise = Promise.resolve(window.Tesseract);
            } else {
                libraryPromise = new Promise((resolve, reject) => {
                    const script = document.createElement("script");
                    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
                    script.onload = () => {
                        if (window.Tesseract) resolve(window.Tesseract);
                        else reject(new Error("Knihovna Tesseract se nenačetla."));
                    };
                    script.onerror = () => {
                        libraryPromise = null;
                        reject(new Error("Nepodařilo se načíst Tesseract.js."));
                    };
                    document.head.appendChild(script);
                });
            }
        }
        return libraryPromise;
    }

    async function getWorker() {
        if (!workerPromise) {
            workerPromise = (async () => {
                const Tesseract = await loadTesseract();
                const worker = await Tesseract.createWorker("eng");
                await worker.setParameters({
                    tessedit_char_whitelist: "0123456789-",
                    tessedit_pageseg_mode: "7"
                });
                return worker;
            })().catch(error => {
                workerPromise = null;
                throw error;
            });
        }
        return workerPromise;
    }

    function getComponents(sourceCanvas) {
        const context = sourceCanvas.getContext("2d");
        const { width, height } = sourceCanvas;
        const pixels = context.getImageData(0, 0, width, height).data;
        const visited = new Uint8Array(width * height);
        const components = [];
        const minPixels = Math.max(40, Math.round(width * height * 0.00008));

        function isInk(index) {
            const offset = index * 4;
            return pixels[offset] + pixels[offset + 1] + pixels[offset + 2] > 180;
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

    function makePreparedCanvas(sourceCanvas, bounds, soft = false) {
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

        const cropImage = cropContext.getImageData(0, 0, cropWidth, cropHeight);
        for (let i = 0; i < cropImage.data.length; i += 4) {
            const brightness = cropImage.data[i] + cropImage.data[i + 1] + cropImage.data[i + 2];
            const ink = soft
                ? Math.max(0, 255 - Math.round((brightness - 45) * 0.7))
                : (brightness > 260 ? 0 : 255);
            cropImage.data[i] = cropImage.data[i + 1] = cropImage.data[i + 2] = ink;
            cropImage.data[i + 3] = 255;
        }
        cropContext.putImageData(cropImage, 0, 0);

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
        outputContext.imageSmoothingEnabled = soft;
        outputContext.drawImage(
            crop,
            margin + Math.round((side - targetWidth) / 2),
            margin + Math.round((side - targetHeight) / 2),
            targetWidth,
            targetHeight
        );

        if (!soft) {
            const image = outputContext.getImageData(0, 0, output.width, output.height);
            for (let i = 0; i < image.data.length; i += 4) {
                const value = image.data[i] < 128 ? 0 : 255;
                image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
                image.data[i + 3] = 255;
            }
            outputContext.putImageData(image, 0, 0);
        }
        return output;
    }

    function getInputCanvases(sourceCanvas) {
        const components = getComponents(sourceCanvas);
        let sign = "";
        let bounds = null;

        if (components.length >= 2) {
            const first = components[0];
            const firstWidth = first.maxX - first.minX + 1;
            const firstHeight = first.maxY - first.minY + 1;
            if (firstWidth > firstHeight * 2.2 && firstHeight < sourceCanvas.height * 0.18) {
                sign = "-";
                const rest = components.slice(1);
                bounds = {
                    minX: Math.min(...rest.map(item => item.minX)),
                    minY: Math.min(...rest.map(item => item.minY)),
                    maxX: Math.max(...rest.map(item => item.maxX)),
                    maxY: Math.max(...rest.map(item => item.maxY))
                };
            }
        }

        if (!bounds && components.length) {
            bounds = {
                minX: Math.min(...components.map(item => item.minX)),
                minY: Math.min(...components.map(item => item.minY)),
                maxX: Math.max(...components.map(item => item.maxX)),
                maxY: Math.max(...components.map(item => item.maxY))
            };
        }

        if (!bounds) return { sign, prepared: null, soft: null, components };
        return {
            sign,
            prepared: makePreparedCanvas(sourceCanvas, bounds, false),
            soft: makePreparedCanvas(sourceCanvas, bounds, true),
            components
        };
    }

    function normalize(text) {
        const match = String(text || "").replace(/\s+/g, "").match(/-?\d+/);
        return match ? match[0] : "";
    }

    async function recognizeImage(worker, image, mode) {
        await worker.setParameters({
            tessedit_char_whitelist: "0123456789-",
            tessedit_pageseg_mode: mode
        });
        const result = await worker.recognize(image);
        return normalize(result.data.text);
    }

    async function recognize(sourceCanvas) {
        const input = getInputCanvases(sourceCanvas);
        if (!input.prepared) return "";

        const worker = await getWorker();
        const mode = input.components.length <= 1 ? "10" : "7";

        let text = await recognizeImage(worker, input.prepared, mode);
        if (!text && input.soft) {
            text = await recognizeImage(worker, input.soft, mode);
        }
        if (!text && mode !== "7") {
            text = await recognizeImage(worker, input.prepared, "7");
        }
        if (!text) return "";
        return input.sign && !text.startsWith("-") ? input.sign + text.replace(/^-/, "") : text;
    }

    window.HravaMatikaOCRTesseract = { recognize };
})();
