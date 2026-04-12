import {ComponentPreview, Previews} from "@react-buddy/ide-toolbox";
import {PaletteTree} from "./palette";
import FormModal from "../pages/application/Form_modal.tsx";
import UploadModal from "../pages/application/upload-modal/Upload_modal.tsx";

const ComponentPreviews = () => {
    return (
        <Previews palette={<PaletteTree/>}>
            <ComponentPreview path="/FormModal">
                <FormModal/>
            </ComponentPreview>
            <ComponentPreview path="/ComponentPreviews">
                <ComponentPreviews/>
            </ComponentPreview>
            <ComponentPreview path="/UploadModal">
                <UploadModal/>
            </ComponentPreview>
        </Previews>
    );
};

export default ComponentPreviews;