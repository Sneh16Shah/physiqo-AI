import io
from PIL import Image, ImageEnhance, ImageOps


class ImagePreprocessor:
    @staticmethod
    def process(image_bytes: bytes) -> bytes:
        if not image_bytes:
            raise ValueError("Empty image payload")

        try:
            image = Image.open(io.BytesIO(image_bytes))
            image.load()
        except Exception as exc:
            raise ValueError(f"Invalid or unsupported image file: {exc}") from exc

        try:
            image = ImageOps.exif_transpose(image)
        except Exception:
            pass

        if image.mode != "RGB":
            image = image.convert("RGB")

        max_size = (2048, 2048)
        image.thumbnail(max_size, Image.Resampling.LANCZOS)

        enhancer = ImageEnhance.Contrast(image)
        image = enhancer.enhance(1.1)

        output = io.BytesIO()
        image.save(output, format="JPEG", quality=92)
        return output.getvalue()

    @staticmethod
    def rotate(image_bytes: bytes, angle: int) -> bytes:
        """Rotate image by angle (90, 180, 270 degrees clockwise)."""
        image = Image.open(io.BytesIO(image_bytes))
        if image.mode != "RGB":
            image = image.convert("RGB")
        # PIL rotate is counter-clockwise, so clockwise angle requires (360 - angle) % 360
        rotated_image = image.rotate((360 - angle) % 360, expand=True)
        output = io.BytesIO()
        rotated_image.save(output, format="JPEG", quality=92)
        return output.getvalue()
