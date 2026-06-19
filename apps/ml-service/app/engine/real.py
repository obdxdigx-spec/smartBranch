class RealEngine:
    _MSG = "real ML engine not wired in Phase 3 (set ML_ENGINE=stub)"

    def ocr(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)

    def classify(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)

    def face_match(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)

    def liveness(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)

    def fraud_check(self, *args, **kwargs):
        raise NotImplementedError(self._MSG)
